import { pickerRequest, validSessionId } from "@/server/google-photos";
import { handle, HttpError, requireUser } from "@/server/http";

export async function GET(request: Request) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    const params = new URL(request.url).searchParams;
    const sessionId = params.get("sessionId");
    const pageToken = params.get("pageToken");
    if (!validSessionId(sessionId) || (pageToken && pageToken.length > 4096))
      throw new HttpError(400, "invalid-request");
    const query = new URLSearchParams({ sessionId, pageSize: "100" });
    if (pageToken) query.set("pageToken", pageToken);
    return pickerRequest(ownerId, `mediaItems?${query}`);
  });
}
