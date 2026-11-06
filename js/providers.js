// One adapter per model provider. Each adapter has the same two functions:
//   listModels(key)  returns the model IDs this key can use
//   generate(...)    returns { text, usage }. schema is optional.
// To add a provider, write another adapter and add it to PROVIDERS.

// Check that the model filters and defaults still match each provider's current models.
const GEMINI_DEFAULTS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const OPENAI_DEFAULTS = ['gpt-5.4-mini', 'gpt-5.4-nano'];

const GEMINI_SKIP = /tts|image|live|audio|embedding|robotics|transcribe|translate|computer-use|omni|banana/;
const OPENAI_SKIP = /gpt-3|audio|realtime|tts|transcribe|image|embedding|search|instruct|codex|moderation|-\d{4}-\d{2}-\d{2}$/;

export class ProviderError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function callApi(label, url, options, model) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new ProviderError(
      `The browser couldn't reach ${label}. Check your connection and try again. If this keeps happening, ${label} may be blocking requests from web pages.`
    );
  }

  const body = await response.json().catch(() => null);
  if (response.ok) return body;

  const detail = body?.error?.message ?? '';
  const keyProblem = response.status === 401 || response.status === 403 || /api key/i.test(detail);

  let message;
  if (keyProblem) message = `${label} rejected this key. Check it and paste it again.`;
  else if (response.status === 404) message = `${model ?? 'This model'} isn't available for this key. Choose another model.`;
  else if (response.status === 429) message = `${label} rate limit or quota reached. Wait a minute, or switch models.`;
  else if (response.status >= 500) message = `${label} had a server problem. Try again.`;
  else message = `${label} couldn't process this request.`;

  throw new ProviderError(detail ? `${message} (${detail})` : message, response.status);
}

const gemini = {
  label: 'Gemini',
  defaultModels: GEMINI_DEFAULTS,

  async listModels(key) {
    const body = await callApi(
      'Gemini',
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
      { headers: { 'x-goog-api-key': key } }
    );
    return (body?.models ?? [])
      .filter((model) => model.supportedGenerationMethods?.includes('generateContent'))
      .map((model) => model.name.replace(/^models\//, ''))
      .filter((id) => id.startsWith('gemini-') && !GEMINI_SKIP.test(id));
  },

  async generate({ key, model, prompt, schema }) {
    const body = await callApi(
      'Gemini',
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          ...(schema && {
            generationConfig: {
              responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema } },
            },
          }),
        }),
      },
      model
    );

    const candidate = body?.candidates?.[0];
    const finish = candidate?.finishReason;
    if (finish === 'MAX_TOKENS' || finish === 'CONTINUATION') {
      throw new ProviderError('The response was cut off before it finished. Ask for fewer questions, or use less course material.');
    }

    const text = (candidate?.content?.parts ?? [])
      .filter((part) => part.text && !part.thought)
      .map((part) => part.text)
      .join('');

    if (!text) {
      const reason = body?.promptFeedback?.blockReason ?? finish ?? 'unknown';
      throw new ProviderError(`Gemini returned no text (reason: ${reason}). Try rewording the request, or switch models.`);
    }

    const usage = body.usageMetadata ?? {};
    return {
      text,
      usage: {
        input: usage.promptTokenCount,
        output: usage.candidatesTokenCount,
        thinking: usage.thoughtsTokenCount,
        total: usage.totalTokenCount,
      },
    };
  },
};

const openai = {
  label: 'OpenAI',
  defaultModels: OPENAI_DEFAULTS,

  async listModels(key) {
    const body = await callApi('OpenAI', 'https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${key}` },
    });
    return (body?.data ?? [])
      .map((model) => model.id)
      .filter((id) => /^(gpt-|o\d)/.test(id) && !OPENAI_SKIP.test(id))
      .sort();
  },

  async generate({ key, model, prompt, schema }) {
    const body = await callApi(
      'OpenAI',
      'https://api.openai.com/v1/responses',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model,
          input: prompt,
          store: false,
          ...(schema && {
            text: { format: { type: 'json_schema', name: 'practice_question', strict: true, schema } },
          }),
        }),
      },
      model
    );

    if (body?.status === 'incomplete') {
      const reason = body.incomplete_details?.reason ?? 'unknown';
      throw new ProviderError(`The response was cut off before it finished (reason: ${reason}). Ask for fewer questions, or use less course material.`);
    }

    const content = (body?.output ?? [])
      .filter((item) => item.type === 'message')
      .flatMap((item) => item.content ?? []);

    const refusal = content.find((part) => part.type === 'refusal');
    if (refusal) throw new ProviderError(`OpenAI declined this request: ${refusal.refusal}`);

    const text = content
      .filter((part) => part.type === 'output_text')
      .map((part) => part.text)
      .join('');

    if (!text) throw new ProviderError('OpenAI returned no text. Try again, or switch models.');

    const usage = body.usage ?? {};
    return {
      text,
      usage: { input: usage.input_tokens, output: usage.output_tokens, total: usage.total_tokens },
    };
  },
};

export const PROVIDERS = { gemini, openai };