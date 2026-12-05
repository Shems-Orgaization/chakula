// app/api/assistant/chats/route.ts
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/assistant-types";

const MAX_LIST = 50;
const MAX_MESSAGES = 200;
const STATES = ["applied", "undone"] as const;

function errJson(message: string, code: string, status: number) {
  return NextResponse.json({ error: message, code }, { status });
}

async function context() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

// GET            → list of chats
// GET ?id=<uuid> → one chat with its messages (oldest first)
export async function GET(request: NextRequest) {
  const { supabase, user } = await context();
  if (!user) return errJson("Unauthorized", "unauthorized", 401);

  const id = request.nextUrl.searchParams.get("id");
  if (id === null) {
    const { data, error } = await supabase
      .from("assistant_chats")
      .select("id,title,page,updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(MAX_LIST);
    if (error) return errJson("Unable to load chats.", "db_error", 500);
    return NextResponse.json({ chats: data ?? [] });
  }

  if (!UUID_RE.test(id)) return errJson("Chat not found.", "not_found", 404);
  const { data: chat, error: chatErr } = await supabase
    .from("assistant_chats")
    .select("id,title,page,updated_at")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (chatErr) return errJson("Unable to load chat.", "db_error", 500);
  if (!chat) return errJson("Chat not found.", "not_found", 404);

  const { data: rows, error } = await supabase
    .from("assistant_messages")
    .select("id,role,text,recipes,actions,applied")
    .eq("chat_id", id)
    .eq("user_id", user.id)
    .order("seq", { ascending: false })
    .limit(MAX_MESSAGES);
  if (error) return errJson("Unable to load chat.", "db_error", 500);

  return NextResponse.json({ chat, messages: (rows ?? []).reverse() });
}

// PATCH { message_id, action_index, state } → remembers that an action was applied or undone
export async function PATCH(request: NextRequest) {
  const { supabase, user } = await context();
  if (!user) return errJson("Unauthorized", "unauthorized", 401);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return errJson("Invalid body.", "invalid_body", 400);
  const { message_id, action_index, state } = body as Record<string, unknown>;

  if (typeof message_id !== "string" || !UUID_RE.test(message_id)) return errJson("message_id invalid", "message_id_invalid", 400);
  if (typeof action_index !== "number" || !Number.isInteger(action_index) || action_index < 0 || action_index > 4) {
    return errJson("action_index invalid", "action_index_invalid", 400);
  }
  if (typeof state !== "string" || !(STATES as readonly string[]).includes(state)) return errJson("state invalid", "state_invalid", 400);

  const { data: row, error } = await supabase
    .from("assistant_messages")
    .select("applied")
    .eq("id", message_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) return errJson("Unable to update.", "db_error", 500);
  if (!row) return errJson("Message not found.", "not_found", 404);

  const current =
    row.applied && typeof row.applied === "object" && !Array.isArray(row.applied)
      ? (row.applied as Record<string, string>)
      : {};
  const { error: upErr } = await supabase
    .from("assistant_messages")
    .update({ applied: { ...current, [String(action_index)]: state } })
    .eq("id", message_id)
    .eq("user_id", user.id);
  if (upErr) return errJson("Unable to update.", "db_error", 500);
  return NextResponse.json({ success: true });
}

// DELETE ?id=<uuid> → deletes the chat and its messages
export async function DELETE(request: NextRequest) {
  const { supabase, user } = await context();
  if (!user) return errJson("Unauthorized", "unauthorized", 401);

  const id = request.nextUrl.searchParams.get("id");
  if (!id || !UUID_RE.test(id)) return errJson("id invalid", "id_invalid", 400);

  const { error } = await supabase.from("assistant_chats").delete().eq("id", id).eq("user_id", user.id);
  if (error) return errJson("Unable to delete chat.", "db_error", 500);
  return new NextResponse(null, { status: 204 });
}