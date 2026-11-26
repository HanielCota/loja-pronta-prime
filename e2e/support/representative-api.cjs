if (!new URL(process.env.DATABASE_URL).pathname.startsWith('/loja_pronta_test_')) {
  throw new Error('Representative chat verification requires an isolated test database.');
}

const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.hostname !== 'api.openai.com') {
    return original(input, init);
  }

  if (url.pathname !== '/v1/responses' || init?.method !== 'POST') {
    throw new Error('Unexpected OpenAI request in the test.');
  }

  const payload = JSON.parse(init.body);
  const hasImage = payload.input.some(
    (turn) =>
      Array.isArray(turn.content) &&
      turn.content.some(
        (part) =>
          part.type === 'input_image' && part.image_url.startsWith('data:image/webp;base64,'),
      ),
  );
  const text =
    hasImage && payload.store === false ? 'Confirmei o print enviado.' : 'Imagem ausente.';
  return Response.json({
    id: 'resp_test',
    object: 'response',
    output: [
      {
        id: 'msg_test',
        role: 'assistant',
        type: 'message',
        status: 'completed',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
  });
};
