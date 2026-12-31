"use client";

import {
  Archive,
  ArchiveRestore,
  Check,
  Pencil,
  Plus,
  Search,
  Tags,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { useMutation, MutationError } from "@/lib/async/use-mutation";
import { LoadState } from "@/components/ui/load-state";
import { ReadFailure, settleReads } from "@/lib/async/settle";
import { useAuth } from "@/lib/auth/auth-context";
import { fieldLimits } from "@/lib/field-limits";
import { useI18n } from "@/lib/i18n/i18n-context";
import { normalizeSearchText } from "@/lib/text/normalize";
import { groupsRepository } from "@/repositories/groups";
import { peopleRepository } from "@/repositories/people";
import type { Group, Person } from "@/types";
import { getPersonInitials, groupNamesForPerson } from "./person-format";

export function PeopleListClient() {
  const { user } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [partial, setPartial] = useState(false);
  const [loadedOwner, setLoadedOwner] = useState("");
  const mutation = useMutation();
  const { locale, t } = useI18n();
  const searchParams = useSearchParams();
  const [people, setPeople] = useState<Person[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [query, setQuery] = useState("");
  const [groupId, setGroupId] = useState(searchParams.get("group") ?? "all");
  const [view, setView] = useState<"active" | "archived">("active");
  const [showGroups, setShowGroups] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [groupError, setGroupError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      return;
    }
    const ownerId = user.uid;
    let cancelled = false;

    async function loadPeople() {
      setLoading(true);
      setError(null);

      try {
        const [peopleResult, groupsResult] = await settleReads([
          peopleRepository.list(ownerId),
          groupsRepository.listByName(ownerId),
        ]);
        if (cancelled) return;
        setPeople(peopleResult);
        setGroups(groupsResult);
      } catch (caught) {
        if (cancelled) return;
        setPartial(caught instanceof ReadFailure && caught.partial);
        setError(t("peoplePage", "loadError"));
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLoadedOwner(ownerId);
        }
      }
    }

    void loadPeople();
    return () => {
      cancelled = true;
    };
  }, [t, user, attempt]);

  const activePeople = useMemo(
    () => people.filter((person) => !person.archivedAt),
    [people],
  );
  const archivedPeople = useMemo(
    () => people.filter((person) => Boolean(person.archivedAt)),
    [people],
  );

  const visibleSource = view === "archived" ? archivedPeople : activePeople;

  const filteredPeople = useMemo(() => {
    const needle = normalizeSearchText(query);

    return visibleSource
      .filter((person) => {
        if (groupId !== "all" && !person.groupIds?.includes(groupId)) {
          return false;
        }

        if (!needle) {
          return true;
        }

        return [
          person.displayName,
          person.firstName,
          person.lastName,
          person.nickname,
        ]
          .filter(Boolean)
          .some((value) => normalizeSearchText(value).includes(needle));
      })
      .sort((first, second) =>
        first.displayName.localeCompare(second.displayName, locale),
      );
  }, [groupId, locale, visibleSource, query]);

  async function archivePerson(person: Person) {
    await mutation.run(async () => {
      if (
        !user ||
        !confirm(
          t("peoplePage", "archiveConfirm", { name: person.displayName }),
        )
      ) {
        return;
      }

      await peopleRepository.archive(user.uid, person.id);
      setPeople((current) =>
        current.map((item) =>
          item.id === person.id ? { ...item, archivedAt: new Date() } : item,
        ),
      );
    });
  }

  async function restorePerson(person: Person) {
    await mutation.run(async () => {
      if (!user) {
        return;
      }

      await peopleRepository.unarchive(user.uid, person.id);
      setPeople((current) =>
        current.map((item) =>
          item.id === person.id ? { ...item, archivedAt: null } : item,
        ),
      );
    });
  }

  function startRenameGroup(group: Group) {
    setGroupError(null);
    setEditingGroupId(group.id);
    setEditingGroupName(group.name);
  }

  async function saveGroupRename(group: Group) {
    await mutation.run(async () => {
      if (!user) return;
      const trimmed = editingGroupName.trim();
      if (!trimmed) {
        setGroupError(t("peoplePage", "groupNameRequired"));
        return;
      }
      if (
        groups.some(
          (item) =>
            item.id !== group.id &&
            item.name.toLowerCase() === trimmed.toLowerCase(),
        )
      ) {
        setGroupError(t("peoplePage", "groupDuplicate"));
        return;
      }
      setGroupError(null);
      await groupsRepository.update(user.uid, group.id, { name: trimmed });
      setGroups((current) =>
        current
          .map((item) =>
            item.id === group.id ? { ...item, name: trimmed } : item,
          )
          .sort((first, second) => first.name.localeCompare(second.name)),
      );
      setEditingGroupId(null);
    });
  }

  async function deleteGroup(group: Group) {
    await mutation.run(async () => {
      if (
        !user ||
        !confirm(t("peoplePage", "deleteGroupConfirm", { name: group.name }))
      ) {
        return;
      }

      setGroupError(null);
      await groupsRepository.delete(user.uid, group.id);
      setGroups((current) => current.filter((item) => item.id !== group.id));
      setPeople((current) =>
        current.map((person) =>
          person.groupIds?.includes(group.id)
            ? {
                ...person,
                groupIds: person.groupIds.filter((id) => id !== group.id),
              }
            : person,
        ),
      );
      if (groupId === group.id) {
        setGroupId("all");
      }
      if (editingGroupId === group.id) {
        setEditingGroupId(null);
      }
    });
  }

  if (loading || loadedOwner !== user?.uid) return <LoadState loading />;
  if (error)
    return (
      <LoadState
        partial={partial}
        retry={() => setAttempt((value) => value + 1)}
      />
    );

  return (
    <fieldset disabled={mutation.pending} className="min-w-0 space-y-4">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <label className="relative block">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t("peoplePage", "searchPlaceholder")}
            placeholder={t("peoplePage", "searchPlaceholder")}
            className="h-10 w-full rounded-lg border bg-white pl-9 pr-3 text-sm outline-none transition focus:border-primary focus:ring-3 focus:ring-ring/30"
          />
        </label>
        <Button asChild className="w-full gap-2 sm:w-auto">
          <Link href="/people/new">
            <Plus className="size-4" aria-hidden="true" />
            {t("peoplePage", "addPerson")}
          </Link>
        </Button>
        <select
          aria-label={t("peoplePage", "allGroups")}
          value={groupId}
          onChange={(event) => setGroupId(event.target.value)}
          className="h-10 rounded-lg border bg-white px-3 text-sm outline-none transition focus:border-primary focus:ring-3 focus:ring-ring/30"
        >
          <option value="all">{t("peoplePage", "allGroups")}</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {archivedPeople.length > 0 || view === "archived" ? (
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              aria-pressed={view === "active"}
              variant={view === "active" ? "default" : "outline"}
              onClick={() => setView("active")}
            >
              {t("peoplePage", "activeTab")}
            </Button>
            <Button
              type="button"
              size="sm"
              aria-pressed={view === "archived"}
              variant={view === "archived" ? "default" : "outline"}
              onClick={() => setView("archived")}
            >
              {t("peoplePage", "archivedTab", { count: archivedPeople.length })}
            </Button>
          </div>
        ) : (
          <div />
        )}
        {groups.length > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-expanded={showGroups}
            onClick={() => {
              setShowGroups((current) => !current);
              setGroupError(null);
              setEditingGroupId(null);
            }}
          >
            <Tags className="size-4" aria-hidden="true" />
            {showGroups
              ? t("peoplePage", "hideGroups")
              : t("peoplePage", "manageGroups")}
          </Button>
        ) : null}
      </div>

      {showGroups ? (
        <section className="space-y-2 rounded-lg border bg-white p-4 shadow-sm">
          <h2 className="text-sm font-semibold">
            {t("peoplePage", "manageGroups")}
          </h2>
          {groupError ? (
            <p role="alert" className="text-sm text-destructive">
              {groupError}
            </p>
          ) : null}
          {groups.length ? (
            <div className="space-y-2">
              {groups.map((group) => (
                <div
                  key={group.id}
                  className="flex items-center justify-between gap-2 rounded-md border p-2"
                >
                  {editingGroupId === group.id ? (
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        value={editingGroupName}
                        maxLength={fieldLimits.groups.name}
                        onChange={(event) =>
                          setEditingGroupName(event.target.value)
                        }
                        aria-label={t("peoplePage", "renameGroup")}
                        className="h-9 min-w-0 flex-1 rounded-lg border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-3 focus:ring-ring/30"
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t("common", "save")}
                        onClick={() => saveGroupRename(group)}
                      >
                        <Check className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t("common", "cancel")}
                        onClick={() => {
                          setEditingGroupId(null);
                          setGroupError(null);
                        }}
                      >
                        <X className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ) : (
                    <>
                      <span className="min-w-0 truncate px-1 text-sm font-medium">
                        {group.name}
                      </span>
                      <div className="flex shrink-0 gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={t("peoplePage", "renameGroup")}
                          onClick={() => startRenameGroup(group)}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={t("peoplePage", "deleteGroup")}
                          onClick={() => deleteGroup(group)}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("peoplePage", "noGroupsYet")}
            </p>
          )}
        </section>
      ) : null}

      {filteredPeople.length ? (
        <div className="grid gap-2">
          {filteredPeople.map((person) => {
            const groupNames = groupNamesForPerson(person, groups);

            return (
              <div
                key={person.id}
                className="flex items-center gap-3 rounded-lg border bg-white p-3 shadow-sm"
              >
                <Link
                  href={`/people/${person.id}`}
                  className="flex min-w-0 flex-1 items-center gap-3"
                >
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-semibold">
                    {getPersonInitials(person)}
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold">
                      {person.displayName}
                    </h2>
                    <p className="truncate text-sm text-muted-foreground">
                      {groupNames.length
                        ? groupNames.join(", ")
                        : (person.emails?.[0]?.value ??
                          person.phoneNumbers?.[0]?.value ??
                          t("peoplePage", "noDetailsYet"))}
                    </p>
                  </div>
                </Link>
                {view === "archived" ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title={t("peoplePage", "restore")}
                    aria-label={t("peoplePage", "restorePerson", {
                      name: person.displayName,
                    })}
                    onClick={() => restorePerson(person)}
                  >
                    <ArchiveRestore className="size-4" aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title={t("peoplePage", "archive")}
                    aria-label={t("peoplePage", "archivePerson", {
                      name: person.displayName,
                    })}
                    onClick={() => archivePerson(person)}
                  >
                    <Archive className="size-4" aria-hidden="true" />
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex min-h-64 items-center justify-center rounded-lg border border-dashed bg-white/70 p-8 text-center">
          <div>
            <UsersRound
              className="mx-auto mb-3 size-5 text-muted-foreground"
              aria-hidden="true"
            />
            <h2 className="font-semibold">
              {view === "archived"
                ? archivedPeople.length
                  ? t("peoplePage", "noMatches")
                  : t("peoplePage", "noArchivedPeople")
                : activePeople.length
                  ? t("peoplePage", "noMatches")
                  : t("peoplePage", "addFirstPerson")}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {view === "archived"
                ? archivedPeople.length
                  ? t("peoplePage", "tryAnotherSearch")
                  : t("peoplePage", "noArchivedHint")
                : activePeople.length
                  ? t("peoplePage", "tryAnotherSearch")
                  : t("peoplePage", "firstPersonHint")}
            </p>
            {view === "active" && !activePeople.length ? (
              <Button asChild className="mt-4">
                <Link href="/people/new">
                  <Plus className="size-4" aria-hidden="true" />
                  {t("peoplePage", "addPerson")}
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      )}
      <MutationError failed={mutation.failed} />
    </fieldset>
  );
}
