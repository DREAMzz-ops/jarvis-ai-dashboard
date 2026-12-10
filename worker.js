const ALLOWED_ORIGIN = "https://dreamzz-ops.github.io";
const MAX_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 3000;
const MAX_TOTAL_LENGTH = 12000;

function jsonResponse(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

function getCorsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin !== ALLOWED_ORIGIN) {
      return jsonResponse({ error: "Origin not allowed." }, 403, {});
    }

    const corsHeaders = getCorsHeaders(origin);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/health") {
      return jsonResponse({
        ok: true,
        configured: Boolean(env.OPENAI_API_KEY && env.JARVIS_RATE_LIMITER)
      }, 200, corsHeaders);
    }
    if (request.method !== "POST" || path !== "/chat") {
      return jsonResponse({ error: "Not found." }, 404, corsHeaders);
    }
    if (!env.OPENAI_API_KEY) {
      return jsonResponse({ error: "The OpenAI API key is not configured on the Worker." }, 503, corsHeaders);
    }
    if (!env.JARVIS_RATE_LIMITER) {
      return jsonResponse({ error: "The Worker rate limiter is not configured." }, 503, corsHeaders);
    }

    const clientIp = request.headers.get("CF-Connecting-IP");
    if (!clientIp) {
      return jsonResponse({ error: "Could not identify the client for rate limiting." }, 400, corsHeaders);
    }
    let rateLimit;
    try {
      rateLimit = await env.JARVIS_RATE_LIMITER.limit({ key: clientIp });
    } catch {
      return jsonResponse({ error: "The rate limiter is temporarily unavailable." }, 503, corsHeaders);
    }
    if (!rateLimit.success) {
      return jsonResponse({ error: "Too many requests. Please wait a minute and try again." }, 429, corsHeaders);
    }

    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 16000) {
      return jsonResponse({ error: "The conversation is too long. Start a new conversation and try again." }, 413, corsHeaders);
    }
    if (!request.headers.get("Content-Type")?.toLowerCase().includes("application/json")) {
      return jsonResponse({ error: "Expected an application/json request." }, 415, corsHeaders);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON request." }, 400, corsHeaders);
    }
    if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > MAX_MESSAGES) {
      return jsonResponse({ error: "Send between 1 and 12 conversation messages." }, 400, corsHeaders);
    }

    let totalLength = 0;
    const messages = [];
    for (const message of body.messages) {
      if (!message || !["user", "assistant"].includes(message.role) || typeof message.content !== "string") {
        return jsonResponse({ error: "Each message needs a user or assistant role and text content." }, 400, corsHeaders);
      }
      const content = message.content.trim();
      if (!content || content.length > MAX_MESSAGE_LENGTH) {
        return jsonResponse({ error: "Each message must be between 1 and 3,000 characters." }, 400, corsHeaders);
      }
      totalLength += content.length;
      messages.push({ role: message.role, content });
    }
    if (totalLength > MAX_TOTAL_LENGTH || messages[messages.length - 1].role !== "user") {
      return jsonResponse({ error: "The conversation is too long or does not end with a user message." }, 400, corsHeaders);
    }

    let upstream;
    try {
      upstream = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          instructions: "You are Jarvis, a helpful, concise AI assistant in a personal command center. Be clear about uncertainty. You cannot access the user's dashboard data or perform actions unless they are provided in the conversation.",
          input: messages,
          max_output_tokens: 500,
          store: false
        })
      });
    } catch {
      return jsonResponse({ error: "Could not reach OpenAI. Please try again." }, 502, corsHeaders);
    }

    let result;
    try {
      result = await upstream.json();
    } catch {
      return jsonResponse({ error: "OpenAI returned an unreadable response." }, 502, corsHeaders);
    }
    if (!upstream.ok) {
      if (upstream.status === 401 || upstream.status === 403) {
        return jsonResponse({ error: "OpenAI rejected the API key. Check the Worker secret." }, 502, corsHeaders);
      }
      if (upstream.status === 429) {
        return jsonResponse({ error: "OpenAI usage limit reached. Check the provider's quota and billing." }, 429, corsHeaders);
      }
      return jsonResponse({ error: "OpenAI could not complete the request. Please try again." }, 502, corsHeaders);
    }

    const reply = (result.output || [])
      .filter((item) => item.type === "message")
      .flatMap((item) => item.content || [])
      .filter((item) => item.type === "output_text" && typeof item.text === "string")
      .map((item) => item.text)
      .join("\n")
      .trim();
    if (!reply) {
      return jsonResponse({ error: "OpenAI returned no text. Please try a different prompt." }, 502, corsHeaders);
    }
    return jsonResponse({ reply }, 200, corsHeaders);
  }
};
