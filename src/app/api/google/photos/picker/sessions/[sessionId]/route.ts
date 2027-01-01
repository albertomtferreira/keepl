import { pickerRequest, validSessionId } from "@/server/google-photos";
import { handle, HttpError, requireUser } from "@/server/http";

type Props = { params: Promise<{ sessionId: string }> };

async function forward(request: Request, props: Props) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    const { sessionId } = await props.params;
    if (!validSessionId(sessionId)) throw new HttpError(400, "invalid-request");
    return pickerRequest(ownerId, `sessions/${sessionId}`, {
      method: request.method,
    });
  });
}

export const GET = forward;
export const DELETE = forward;
