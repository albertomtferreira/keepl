"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { deleteField } from "firebase/firestore";
import { ArrowLeft, Plus, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useRef } from "react";
import { Controller, useWatch, useFieldArray, useForm } from "react-hook-form";

import { FlexibleDatePicker } from "@/components/ui/flexible-date-picker";
import { Button } from "@/components/ui/button";
import { suggestedGroupNames } from "@/features/groups/group-suggestions";
import {
  createPersonSchema,
  personDisplayName,
  type PersonFormValues,
} from "@/features/people/person-validation";
import { useMutation, MutationError } from "@/lib/async/use-mutation";
import { LoadState } from "@/components/ui/load-state";
import { useAuth } from "@/lib/auth/auth-context";
import { fieldLimits } from "@/lib/field-limits";
import { useI18n } from "@/lib/i18n/i18n-context";
import { groupsRepository } from "@/repositories/groups";
import { peopleRepository } from "@/repositories/people";
import type { Group, Person } from "@/types";
import {
  birthdayInputValue,
  normalizeContactPoints,
  parseBirthdayInput,
} from "./person-format";

type PersonFormProps = {
  person?: Person;
};

export function PersonForm({ person }: PersonFormProps) {
  const router = useRouter();
  const { user } = useAuth();
  const mutation = useMutation();
  const [choicesFailed, setChoicesFailed] = useState(false);
  const [choicesReady, setChoicesReady] = useState(false);
  const [choiceAttempt, setChoiceAttempt] = useState(0);
  const requestId = useRef<string | null>(null);
  const groupRequests = useRef(new Map<string, string>());
  const { t } = useI18n();
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>(
    person?.groupIds ?? [],
  );
  const [newGroupName, setNewGroupName] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) {
      return;
    }

    let cancelled = false;
    groupsRepository
      .listByName(user.uid)
      .then((records) => {
        if (!cancelled) {
          setGroups(records);
          setChoicesReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) setChoicesFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user, choiceAttempt]);

  const suggestedGroupsToCreate = useMemo(() => {
    const existing = new Set(groups.map((group) => group.name.toLowerCase()));

    return suggestedGroupNames.filter(
      (name) => !existing.has(name.toLowerCase()),
    );
  }, [groups]);

  const personSchema = useMemo(
    () =>
      createPersonSchema({
        firstNameRequired: t("personForm", "validationFirstName"),
        validBirthday: t("datePicker", "invalidDate"),
        validEmail: t("personForm", "validationEmail"),
        socialPlatformRequired: t("socialProfiles", "platformRequired"),
        socialContactRequired: t("socialProfiles", "contactRequired"),
        socialUrlInvalid: t("socialProfiles", "invalidUrl"),
        tooLong: (max) => t("common", "tooLong", { max }),
        fullNameTooLong: (max) => t("personForm", "fullNameTooLong", { max }),
      }),
    [t],
  );

  const {
    formState: { errors, isSubmitted },
    handleSubmit,
    trigger,
    register,
    control,
    setValue,
  } = useForm<PersonFormValues>({
    resolver: zodResolver(personSchema),
    values: {
      firstName:
        person?.firstName ||
        (!person?.lastName ? person?.displayName : "") ||
        "",
      lastName: person?.lastName ?? "",
      nickname: person?.nickname ?? "",
      birthday: birthdayInputValue(person?.birthday),
      includeBirthdayYear: Boolean(person?.birthday?.year),
      phoneNumbers: person?.phoneNumbers?.length
        ? person.phoneNumbers.map((item) => ({
            label: item.label ?? "",
            value: item.value,
            primary: Boolean(item.primary),
          }))
        : [{ label: "", value: "", primary: true }],
      emails: person?.emails?.length
        ? person.emails.map((item) => ({
            label: item.label ?? "",
            value: item.value,
            primary: Boolean(item.primary),
          }))
        : [{ label: "", value: "", primary: true }],
      socialProfiles: person?.socialProfiles ?? [],
    },
  });
  const includeBirthdayYear = useWatch({
    control,
    name: "includeBirthdayYear",
  });
  const phoneNumbers = useFieldArray({ control, name: "phoneNumbers" });
  const emails = useFieldArray({ control, name: "emails" });
  const socialProfiles = useFieldArray({ control, name: "socialProfiles" });

  useEffect(() => {
    if (isSubmitted) void trigger();
  }, [isSubmitted, t, trigger]);

  const groupLimitReached =
    selectedGroupIds.length >= fieldLimits.people.groupIds;

  function toggleGroup(groupId: string) {
    setSelectedGroupIds((current) =>
      current.includes(groupId)
        ? current.filter((id) => id !== groupId)
        : [...current, groupId],
    );
  }

  async function createGroup(name: string) {
    await mutation.run(async () => {
      if (!user) {
        setFormError(t("personForm", "signInAddGroup"));
        return;
      }

      const trimmedName = name.trim();

      if (!trimmedName) {
        return;
      }

      const existing = groups.find(
        (group) => group.name.toLowerCase() === trimmedName.toLowerCase(),
      );

      if (existing) {
        setSelectedGroupIds((current) =>
          current.includes(existing.id) ? current : [...current, existing.id],
        );
        setNewGroupName("");
        return;
      }

      const groupKey = trimmedName.toLowerCase();
      if (!groupRequests.current.has(groupKey))
        groupRequests.current.set(groupKey, crypto.randomUUID());
      const id = await groupsRepository.create(
        user.uid,
        { name: trimmedName },
        groupRequests.current.get(groupKey),
      );
      const created = await groupsRepository.getById(user.uid, id);

      if (!created) throw new Error("record-unavailable");
      if (created) {
        setGroups((current) =>
          [...current, created].sort((first, second) =>
            first.name.localeCompare(second.name),
          ),
        );
        setSelectedGroupIds((current) => [...current, id]);
      }

      setNewGroupName("");
    });
  }

  async function onSubmit(values: PersonFormValues) {
    await mutation.run(async () => {
      if (!user) {
        setFormError(t("personForm", "signInSave"));
        return;
      }

      setSaving(true);
      setFormError(null);

      try {
        const parsedBirthday = values.birthday
          ? parseBirthdayInput(
              values.birthday,
              Boolean(values.includeBirthdayYear),
            )
          : undefined;
        const basePayload = {
          displayName: personDisplayName(values),
          firstName: values.firstName,
          phoneNumbers: normalizeContactPoints(values.phoneNumbers),
          emails: normalizeContactPoints(values.emails),
          socialProfiles: (values.socialProfiles ?? []).map((profile) => ({
            platform: profile.platform,
            ...(profile.handle ? { handle: profile.handle } : {}),
            ...(profile.url ? { url: profile.url } : {}),
          })),
          groupIds: selectedGroupIds,
          source: person?.source ?? "manual",
          archivedAt: person?.archivedAt ?? null,
          ...(person?.sourceId ? { sourceId: person.sourceId } : {}),
          ...(person?.photo ? { photo: person.photo } : {}),
        };

        if (person) {
          await peopleRepository.update(user.uid, person.id, {
            ...basePayload,
            lastName: values.lastName ? values.lastName : deleteField(),
            nickname: values.nickname ? values.nickname : deleteField(),
            birthday: parsedBirthday ?? deleteField(),
          });
          router.push(`/people/${person.id}`);
        } else {
          const id = await peopleRepository.create(
            user.uid,
            {
              ...basePayload,
              ...(values.lastName ? { lastName: values.lastName } : {}),
              ...(values.nickname ? { nickname: values.nickname } : {}),
              ...(parsedBirthday ? { birthday: parsedBirthday } : {}),
            },
            (requestId.current ??= crypto.randomUUID()),
          );
          router.push(`/people/${id}`);
        }
      } catch {
        setFormError(t("personForm", "saveError"));
      } finally {
        setSaving(false);
      }
    });
  }

  if (choicesFailed)
    return (
      <LoadState
        retry={() => {
          setChoicesReady(false);
          setChoicesFailed(false);
          setChoiceAttempt((value) => value + 1);
        }}
      />
    );
  if (!choicesReady) return <LoadState loading />;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
      <MutationError failed={mutation.failed} />
      <fieldset disabled={mutation.pending} className="min-w-0 space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("personForm", "firstName")}
            error={errors.firstName?.message}
          >
            <input
              className={inputClassName}
              autoComplete="given-name"
              {...register("firstName")}
            />
          </Field>
          <Field
            label={t("personForm", "lastName")}
            error={errors.lastName?.message}
          >
            <input
              className={inputClassName}
              autoComplete="family-name"
              {...register("lastName")}
            />
          </Field>
          <Field
            label={t("personForm", "nickname")}
            error={errors.nickname?.message}
          >
            <input className={inputClassName} {...register("nickname")} />
          </Field>
          <Controller
            control={control}
            name="birthday"
            render={({ field }) => (
              <FlexibleDatePicker
                value={field.value ?? ""}
                onChange={field.onChange}
                includeYear={Boolean(includeBirthdayYear)}
                onYearChange={(value) =>
                  setValue("includeBirthdayYear", value, {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
                label={t("personForm", "birthday")}
                error={errors.birthday?.message}
              />
            )}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <section className="space-y-3 rounded-lg border bg-white p-4">
            <h2 className="text-sm font-medium">{t("personForm", "phones")}</h2>
            {phoneNumbers.fields.map((field, index) => (
              <div
                key={field.id}
                className="grid gap-2 sm:grid-cols-[1fr_minmax(0,0.8fr)_auto] sm:items-end"
              >
                <Field
                  label={t("personForm", "phone")}
                  error={errors.phoneNumbers?.[index]?.value?.message}
                >
                  <input
                    className={inputClassName}
                    type="tel"
                    autoComplete="tel"
                    {...register(`phoneNumbers.${index}.value`)}
                  />
                </Field>
                <Field
                  label={t("personForm", "contactLabel")}
                  error={errors.phoneNumbers?.[index]?.label?.message}
                >
                  <input
                    className={inputClassName}
                    placeholder={t("personForm", "contactLabelPlaceholder")}
                    {...register(`phoneNumbers.${index}.label`)}
                  />
                </Field>
                {phoneNumbers.fields.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("personForm", "removePhone", {
                      count: index + 1,
                    })}
                    onClick={() => phoneNumbers.remove(index)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={
                phoneNumbers.fields.length >= fieldLimits.people.phoneNumbers
              }
              onClick={() =>
                phoneNumbers.append({ label: "", value: "", primary: false })
              }
            >
              <Plus className="size-4" aria-hidden="true" />
              {t("personForm", "addPhone")}
            </Button>
          </section>

          <section className="space-y-3 rounded-lg border bg-white p-4">
            <h2 className="text-sm font-medium">{t("personForm", "emails")}</h2>
            {emails.fields.map((field, index) => (
              <div
                key={field.id}
                className="grid gap-2 sm:grid-cols-[1fr_minmax(0,0.8fr)_auto] sm:items-end"
              >
                <Field
                  label={t("personForm", "email")}
                  error={errors.emails?.[index]?.value?.message}
                >
                  <input
                    className={inputClassName}
                    type="email"
                    autoComplete="email"
                    {...register(`emails.${index}.value`)}
                  />
                </Field>
                <Field
                  label={t("personForm", "contactLabel")}
                  error={errors.emails?.[index]?.label?.message}
                >
                  <input
                    className={inputClassName}
                    placeholder={t("personForm", "contactLabelPlaceholder")}
                    {...register(`emails.${index}.label`)}
                  />
                </Field>
                {emails.fields.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("personForm", "removeEmail", {
                      count: index + 1,
                    })}
                    onClick={() => emails.remove(index)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={emails.fields.length >= fieldLimits.people.emails}
              onClick={() =>
                emails.append({ label: "", value: "", primary: false })
              }
            >
              <Plus className="size-4" aria-hidden="true" />
              {t("personForm", "addEmail")}
            </Button>
          </section>
        </div>

        <section
          id="social-profiles"
          className="scroll-mt-24 space-y-3 rounded-lg border bg-white p-4"
          aria-labelledby="social-profiles-title"
        >
          <h2 id="social-profiles-title" className="text-sm font-medium">
            {t("socialProfiles", "title")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t("socialProfiles", "hint")}
          </p>
          <datalist id="social-platform-suggestions">
            {[
              "Instagram",
              "Facebook",
              "LinkedIn",
              "X",
              "TikTok",
              "Bluesky",
              "Mastodon",
              "GitHub",
              "YouTube",
            ].map((platform) => (
              <option key={platform} value={platform} />
            ))}
          </datalist>
          {!socialProfiles.fields.length ? (
            <p className="text-sm text-muted-foreground">
              {t("socialProfiles", "empty")}
            </p>
          ) : null}
          {socialProfiles.fields.map((field, index) => (
            <fieldset
              key={field.id}
              className="space-y-3 rounded-lg border p-3"
            >
              <legend className="px-1 text-sm font-medium">
                {t("socialProfiles", "profileNumber", { count: index + 1 })}
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label={t("socialProfiles", "platform")}
                  error={errors.socialProfiles?.[index]?.platform?.message}
                >
                  <input
                    className={inputClassName}
                    list="social-platform-suggestions"
                    autoComplete="off"
                    {...register(`socialProfiles.${index}.platform`)}
                  />
                </Field>
                <Field
                  label={t("socialProfiles", "handle")}
                  error={errors.socialProfiles?.[index]?.handle?.message}
                >
                  <input
                    className={inputClassName}
                    autoComplete="off"
                    {...register(`socialProfiles.${index}.handle`)}
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field
                    label={t("socialProfiles", "url")}
                    error={errors.socialProfiles?.[index]?.url?.message}
                  >
                    <input
                      className={inputClassName}
                      inputMode="url"
                      autoComplete="off"
                      {...register(`socialProfiles.${index}.url`)}
                    />
                  </Field>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t("socialProfiles", "removeNumber", {
                  count: index + 1,
                })}
                onClick={() => socialProfiles.remove(index)}
              >
                {t("socialProfiles", "remove")}
              </Button>
            </fieldset>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              socialProfiles.fields.length >= fieldLimits.people.socialProfiles
            }
            onClick={() =>
              socialProfiles.append({ platform: "", handle: "", url: "" })
            }
          >
            {t("socialProfiles", "add")}
          </Button>
        </section>

        <div className="space-y-3 rounded-lg border bg-white p-4">
          <div>
            <h2 className="text-sm font-medium">{t("personForm", "groups")}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("personForm", "groupsHint")}
            </p>
          </div>
          {groups.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {groups.map((group) => (
                <label
                  key={group.id}
                  className="flex min-h-9 items-center gap-2 rounded-lg border px-3 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={selectedGroupIds.includes(group.id)}
                    disabled={
                      groupLimitReached && !selectedGroupIds.includes(group.id)
                    }
                    onChange={() => toggleGroup(group.id)}
                    className="size-4 accent-primary"
                  />
                  <span>{group.name}</span>
                </label>
              ))}
            </div>
          ) : null}
          {suggestedGroupsToCreate.length ? (
            <div className="flex flex-wrap gap-2">
              {suggestedGroupsToCreate.map((name) => (
                <Button
                  key={name}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={groupLimitReached}
                  onClick={() => createGroup(name)}
                >
                  {t("personForm", "addSuggestedGroup", { name })}
                </Button>
              ))}
            </div>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <input
              value={newGroupName}
              maxLength={fieldLimits.groups.name}
              onChange={(event) => setNewGroupName(event.target.value)}
              className={inputClassName}
              aria-label={t("personForm", "newGroupName")}
              placeholder={t("personForm", "newGroupName")}
            />
            <Button
              type="button"
              variant="outline"
              disabled={groupLimitReached}
              onClick={() => createGroup(newGroupName)}
            >
              {t("personForm", "addGroup")}
            </Button>
          </div>
        </div>

        {formError ? (
          <p className="text-sm text-destructive">{formError}</p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button asChild variant="ghost">
            <Link href={person ? `/people/${person.id}` : "/people"}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t("common", "back")}
            </Link>
          </Button>
          <Button type="submit" disabled={saving}>
            <Save className="size-4" aria-hidden="true" />
            {saving ? t("common", "saving") : t("common", "savePerson")}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

const inputClassName =
  "h-10 w-full rounded-lg border bg-white px-3 text-sm outline-none transition focus:border-primary focus:ring-3 focus:ring-ring/30";

function Field({
  children,
  error,
  hint,
  label,
}: {
  children: React.ReactNode;
  error?: string;
  hint?: string;
  label: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && !error ? (
        <span className="block text-xs text-muted-foreground">{hint}</span>
      ) : null}
      {error ? (
        <span className="block text-xs text-destructive">{error}</span>
      ) : null}
    </label>
  );
}
