import {
  doc,
  runTransaction,
  serverTimestamp,
  where,
  type Transaction,
} from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import * as repositories from "@/repositories";
import { contactImportId } from "@/services/google/contacts/model";
import {
  buildPlan,
  references,
  lockPlan,
  applyActions,
  executePlan,
  lifecycleCollections,
  type Backend,
  type Plan,
  type RecordData,
  type TransactionPort,
  type Snapshot,
  type Target,
} from "./plan";
export type { Plan, Target } from "./plan";

const collectionRepositories = {
  people: repositories.peopleRepository,
  groups: repositories.groupsRepository,
  relationships: repositories.relationshipsRepository,
  importantDates: repositories.importantDatesRepository,
  personNotes: repositories.personNotesRepository,
  memories: repositories.memoriesRepository,
  interactions: repositories.interactionsRepository,
  reminders: repositories.remindersRepository,
};

function emptySnapshot(): Snapshot {
  return {
    people: [],
    groups: [],
    relationships: [],
    importantDates: [],
    personNotes: [],
    memories: [],
    interactions: [],
    reminders: [],
  };
}

async function loadScopedTarget(
  ownerId: string,
  target: Target,
): Promise<Snapshot> {
  const snapshot = emptySnapshot();

  if (target.collection === "importantDates") {
    const [root, reminders] = await Promise.all([
      repositories.importantDatesRepository.getById(ownerId, target.id),
      repositories.remindersRepository.list(ownerId, {
        constraints: [where("importantDateId", "==", target.id)],
        scanAll: true,
      }),
    ]);
    snapshot.importantDates = root ? [root as unknown as RecordData] : [];
    snapshot.reminders = reminders as unknown as RecordData[];
    return snapshot;
  }

  if (target.collection === "memories") {
    const [root, reminders] = await Promise.all([
      repositories.memoriesRepository.getById(ownerId, target.id),
      repositories.remindersRepository.list(ownerId, { scanAll: true }),
    ]);
    snapshot.memories = root ? [root as unknown as RecordData] : [];
    snapshot.reminders = reminders as unknown as RecordData[];
    return snapshot;
  }

  if (target.collection === "groups") {
    const [root, people] = await Promise.all([
      repositories.groupsRepository.getById(ownerId, target.id),
      repositories.peopleRepository.list(ownerId, { scanAll: true }),
    ]);
    snapshot.groups = root ? [root as unknown as RecordData] : [];
    snapshot.people = people as unknown as RecordData[];
    return snapshot;
  }

  // target.collection === "people": use existing composite indexes on person-scoped collections.
  const [
    root,
    personNotes,
    importantDates,
    interactions,
    outgoingRelationships,
    incomingRelationships,
    memories,
    reminders,
  ] = await Promise.all([
    repositories.peopleRepository.getById(ownerId, target.id),
    repositories.personNotesRepository.list(ownerId, {
      constraints: [where("personId", "==", target.id)],
      scanAll: true,
    }),
    repositories.importantDatesRepository.list(ownerId, {
      constraints: [where("personId", "==", target.id)],
      scanAll: true,
    }),
    repositories.interactionsRepository.list(ownerId, {
      constraints: [where("personId", "==", target.id)],
      scanAll: true,
    }),
    repositories.relationshipsRepository.list(ownerId, {
      constraints: [where("fromPersonId", "==", target.id)],
      scanAll: true,
    }),
    repositories.relationshipsRepository.list(ownerId, {
      constraints: [where("toPersonId", "==", target.id)],
      scanAll: true,
    }),
    repositories.memoriesRepository.list(ownerId, {
      constraints: [where("peopleIds", "array-contains", target.id)],
      scanAll: true,
    }),
    repositories.remindersRepository.list(ownerId, { scanAll: true }),
  ]);

  const uniqueRelationships = new Map<string, RecordData>();
  for (const relationship of [
    ...outgoingRelationships,
    ...incomingRelationships,
  ]) {
    uniqueRelationships.set(
      relationship.id,
      relationship as unknown as RecordData,
    );
  }

  snapshot.people = root ? [root as unknown as RecordData] : [];
  snapshot.personNotes = personNotes as unknown as RecordData[];
  snapshot.importantDates = importantDates as unknown as RecordData[];
  snapshot.interactions = interactions as unknown as RecordData[];
  snapshot.relationships = [...uniqueRelationships.values()];
  snapshot.memories = memories as unknown as RecordData[];
  snapshot.reminders = reminders as unknown as RecordData[];
  return snapshot;
}

async function resolveGoogleContactClaimId(plan: Plan) {
  if (plan.target?.collection !== "people") return null;
  const link = plan.root?.googleContact as
    { accountId?: unknown; resourceName?: unknown } | undefined;
  if (
    typeof link?.accountId !== "string" ||
    typeof link?.resourceName !== "string"
  ) {
    return null;
  }
  return contactImportId(plan.ownerId, link.accountId, link.resourceName);
}

export const lifecycleBackend: Backend = {
  async load(ownerId, target) {
    if (target) {
      return loadScopedTarget(ownerId, target);
    }
    return Object.fromEntries(
      await Promise.all(
        lifecycleCollections.map(async (key) => [
          key,
          await collectionRepositories[key].list(ownerId, { scanAll: true }),
        ]),
      ),
    ) as Snapshot;
  },
  async lock(plan) {
    return runTransaction(db, (transaction) =>
      lockPlan(plan, port(transaction)),
    );
  },
  async apply(plan, actions, finish) {
    const claimId = finish ? await resolveGoogleContactClaimId(plan) : null;
    await runTransaction(db, async (transaction) => {
      const claimRef = claimId ? doc(db, "googleContactLinks", claimId) : null;
      const claimSnap = claimRef ? await transaction.get(claimRef) : null;
      await applyActions(
        plan,
        actions,
        port(transaction),
        finish,
        serverTimestamp(),
      );
      if (
        claimRef &&
        claimSnap?.exists() &&
        claimSnap.data().ownerId === plan.ownerId &&
        claimSnap.data().personId === plan.target?.id
      ) {
        transaction.delete(claimRef);
      }
    });
  },
};

function port(transaction: Transaction): TransactionPort {
  return {
    async get(collection, id) {
      const snapshot = await transaction.get(doc(db, collection, id));
      return snapshot.exists()
        ? ({ ...snapshot.data(), id: snapshot.id } as RecordData)
        : null;
    },
    update(collection, id, patch) {
      transaction.update(doc(db, collection, id), patch);
    },
    delete(collection, id) {
      transaction.delete(doc(db, collection, id));
    },
  };
}

export async function previewLifecycle(ownerId: string, target?: Target) {
  const data = await lifecycleBackend.load(ownerId, target);
  if (
    target &&
    !data[target.collection].some((record) => record.id === target.id)
  ) {
    if (
      lifecycleCollections.some((key) =>
        data[key].some((record) =>
          references(key, record).some(
            ([collection, id]) =>
              collection === target.collection && id === target.id,
          ),
        ),
      )
    )
      throw new Error("changed-plan");
    return { ownerId, target, actions: [] } satisfies Plan;
  }
  return buildPlan(ownerId, data, target);
}
export async function confirmLifecycle(
  plan: Plan,
  progress?: (count: number) => void,
) {
  await executePlan(plan, lifecycleBackend, progress);
}
