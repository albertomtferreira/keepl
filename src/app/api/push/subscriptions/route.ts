import { handle, jsonBody, reply, requireUser } from "@/server/http";
import { removeSubscription, saveSubscription } from "@/server/push";

export async function POST(request: Request) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    await saveSubscription(ownerId, await jsonBody(request));
    return reply({ ok: true });
  });
}

export async function DELETE(request: Request) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    await removeSubscription(ownerId, (await jsonBody(request)).endpoint);
    return reply({ ok: true });
  });
}
