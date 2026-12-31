import { handle, reply, requireCronSecret } from "@/server/http";
import { HttpError } from "@/server/http";
import { sweepPhotos } from "@/server/photo-store";
import { pushPublicKey } from "@/server/push";
import { runReminders } from "@/server/reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Called every 15 minutes by Cloud Scheduler. */
export async function POST(request: Request) {
  return handle(async () => {
    requireCronSecret(request);
    if (!pushPublicKey()) throw new HttpError(503, "not-configured");
    const reminders = await runReminders();
    // Photo tidy-up must never delay or fail the reminders.
    const photosRemoved = await sweepPhotos().catch((error) => {
      console.error(
        "photo-sweep-failed",
        error instanceof Error ? error.message : "unknown",
      );
      return null;
    });
    return reply({ ...reminders, photosRemoved }, reminders.failed ? 500 : 200);
  });
}
