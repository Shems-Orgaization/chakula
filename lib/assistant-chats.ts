// lib/assistant-chats.ts
// Server only: saves one assistant turn (user message + reply) into a chat thread.
import type { createClient } from "@/lib/supabase/server";
import type { AssistantAction, AssistantPage, RecipeCard } from "@/lib/assistant-types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export async function saveTurn(
  supabase: Supabase,
  userId: string,
  chatId: string | null,
  page: AssistantPage,
  userText: string,
  reply: { text: string; recipes: RecipeCard[]; actions: AssistantAction[] },
): Promise<{ chatId: string; messageId: string } | null> {
  let id = chatId;

  // A chat id that isn't this user's (or was deleted) starts a new chat instead.
  if (id) {
    const { data, error } = await supabase
      .from("assistant_chats")
      .select("id")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) return null;
    if (!data) id = null;
  }

  if (!id) {
    const title = userText.replace(/\s+/g, " ").trim().slice(0, 60) || "New chat";
    const { data, error } = await supabase
      .from("assistant_chats")
      .insert({ user_id: userId, title, page })
      .select("id")
      .single();
    if (error || !data) return null;
    id = data.id as string;
  }

  const { data: rows, error } = await supabase
    .from("assistant_messages")
    .insert([
      { chat_id: id, user_id: userId, role: "user", text: userText },
      { chat_id: id, user_id: userId, role: "assistant", text: reply.text, recipes: reply.recipes, actions: reply.actions },
    ])
    .select("id, role");
  if (error || !rows) return null;

  const assistantRow = rows.find((r: { role: string }) => r.role === "assistant");
  if (!assistantRow) return null;

  await supabase
    .from("assistant_chats")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId);

  return { chatId: id, messageId: assistantRow.id as string };
}