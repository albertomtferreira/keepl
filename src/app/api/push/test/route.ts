import { createTranslator } from "@/lib/i18n/translate";
import { normalizeLocale } from "@/lib/i18n/config";
import { handle, HttpError, jsonBody, reply, requireUser } from "@/server/http";
import { pushPublicKey, pushToOwner } from "@/server/push";

export async function POST(request: Request) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    if (!pushPublicKey()) throw new HttpError(503, "not-configured");
    const { locale } = await jsonBody(request);
    const t = createTranslator(
      normalizeLocale(typeof locale === "string" ? locale : null),
    );
    const result = await pushToOwner(ownerId, {
      title: t("notifications", "testTitle"),
      body: t("notifications", "testBody"),
      url: "/settings",
      tag: "keepl-test",
    });
    return reply(result);
  });
}
