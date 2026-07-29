import { NextResponse } from "next/server";

import { HEALTH_RESPONSE } from "@/lib/constants";

export function GET() {
  return NextResponse.json(HEALTH_RESPONSE);
}
