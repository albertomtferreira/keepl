import { reply } from "@/server/http";
import { pushPublicKey } from "@/server/push";

export const dynamic = "force-dynamic";

export function GET() {
  return reply({ publicKey: pushPublicKey() });
}
