import { openai } from '@ai-sdk/openai';
import { anthropic } from '@ai-sdk/anthropic';
import { convertToModelMessages, streamText, type UIMessage } from 'ai';
import { adminDb } from '@/lib/adminDb';
import systemPrompt from '@/prompts/system.txt';
import { id as createId, User } from '@sidekickdb/core';
import { after } from 'next/server';
import { notFound } from 'next/navigation';

export const runtime = 'nodejs';
export const maxDuration = 60;

type ChatRequest = {
  messages?: UIMessage[];
  id?: string;
  ownerId?: string;
};

// SidekickDB: no pre-generated responses; they came from upstream's hosted
// servers. The chosen provider's key must be set.
function getModel() {
  const modelId = process.env.AI_MODEL?.trim() || 'gpt-5-codex';
  if (modelId.startsWith('claude')) {
    return process.env.ANTHROPIC_API_KEY
      ? { model: anthropic(modelId) }
      : { missingKey: 'ANTHROPIC_API_KEY', modelId };
  }
  return process.env.OPENAI_API_KEY
    ? { model: openai(modelId) }
    : { missingKey: 'OPENAI_API_KEY', modelId };
}

async function saveChat(chatId: string, user: User, messages: UIMessage[]) {
  const data = await adminDb.query({
    chats: {
      $: {
        where: {
          id: chatId,
          // Ensures that only the user who created the chat can trigger
          // the message endpoint for it.
          owner: user.id,
        },
      },
      messages: {},
    },
  });

  const chat = data.chats[0];

  if (!chat) {
    notFound();
  }

  const txes = [];
  const existingMessageIds = new Set(chat.messages.map((m) => m.id));
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (existingMessageIds.has(msg.id)) continue;

    txes.push(
      adminDb.tx.messages[msg.id]
        .create({
          createdAt: Date.now(),
          role: msg.role,
          parts: msg.parts,
          order: i,
        })
        .link({ chat: chatId }),
    );
  }
  if (txes.length) {
    await adminDb.transact(txes);
  }
}

export async function POST(request: Request) {
  const user = await adminDb.auth.getUserFromRequest(request);
  if (!user) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as ChatRequest;
  const { messages = [], id: chatId } = body;

  if (messages.length === 0 || !chatId) {
    return Response.json(
      { error: 'Missing messages or chatId.' },
      { status: 400 },
    );
  }

  const picked = getModel();
  if (!('model' in picked)) {
    return Response.json(
      { error: `Set ${picked.missingKey} to use the model ${picked.modelId}.` },
      { status: 500 },
    );
  }
  const { model } = picked;

  await saveChat(chatId, user, messages);

  await adminDb.transact(
    adminDb.tx.chats[chatId].update({ modelId: model.modelId }),
  );

  const result = streamText({
    model,
    system: systemPrompt,
    messages: await convertToModelMessages(messages),
  });

  return result.toUIMessageStreamResponse({
    originalMessages: messages,
    generateMessageId: createId,
    onFinish: async ({ messages }) => {
      await saveChat(chatId, user, messages);
    },
    consumeSseStream: async ({ stream: sseStream }) => {
      const writeStream = adminDb.streams.createWriteStream({
        clientId: createId(),
        waitUntil: after,
      });
      sseStream.pipeTo(writeStream).catch((err) => {
        console.error('Failed to pipe SSE stream', err);
      });
      // Wait for the server to create the stream and assign it
      // a streamId, then link it to the chat
      const streamId = await writeStream.streamId();
      await adminDb.transact(
        adminDb.tx.$streams[streamId].link({ chat: chatId }),
      );
    },
  });
}
