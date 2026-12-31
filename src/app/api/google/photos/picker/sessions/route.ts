import { pickerRequest } from "@/server/google-photos";
import { handle, requireUser } from "@/server/http";

export async function POST(request: Request) {
  return handle(async () =>
    pickerRequest(await requireUser(request), "sessions", {
      method: "POST",
      body: JSON.stringify({ pickingConfig: { maxItemCount: "50" } }),
    }),
  );
}
