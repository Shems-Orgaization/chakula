// app/api/budget/route.ts
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { BUDGET_PERIODS, type BudgetPeriod } from "@/lib/budget";
import { getBudgetReport, isValidDate, safeTz, todayIn } from "@/lib/budget-server";

function errJson(message: string, code: string, status: number) {
  return NextResponse.json({ error: message, code }, { status });
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return errJson("Unauthorized", "unauthorized", 401);

  const params = request.nextUrl.searchParams;
  const period = params.get("period") ?? "month";
  if (!(BUDGET_PERIODS as string[]).includes(period)) return errJson("period invalid", "period_invalid", 400);

  const tz = safeTz(params.get("tz"));
  const date = params.get("date") ?? todayIn(tz);
  if (!isValidDate(date)) return errJson("date invalid", "date_invalid", 400);
  const year = Number(date.slice(0, 4));
  if (year < 2000 || year > 2100) return errJson("date invalid", "date_invalid", 400);

  const res = await getBudgetReport(supabase, user.id, period as BudgetPeriod, date, tz);
  if (!res.ok) return errJson("Unable to load your budget.", "db_error", 500);
  return NextResponse.json(res.report, { headers: { "Cache-Control": "no-store" } });
}