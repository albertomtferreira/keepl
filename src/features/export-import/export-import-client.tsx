"use client";

import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileJson,
  Search,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/i18n-context";
import { normalizeSearchText } from "@/lib/text/normalize";
import {
  addPhotoFiles,
  exportKeeplData,
  getExportCollections,
  serializeKeeplExport,
} from "@/services/export/export-data";
import {
  getImportIssues,
  ImportLimitError,
  importKeeplData,
  parseKeeplImportJson,
  previewKeeplImport,
} from "@/services/import/import-data";
import type {
  ImportPreview,
  ImportSelection,
  KeeplExportCollection,
} from "@/types";

const AUTO_EXPAND_LIMIT = 50;
const RECORD_PAGE_SIZE = 100;

const collectionLabelKeys = {
  people: "collectionPeople",
  groups: "collectionGroups",
  relationships: "collectionRelationships",
  importantDates: "collectionImportantDates",
  personNotes: "collectionPersonNotes",
  memories: "collectionMemories",
  interactions: "collectionInteractions",
  reminders: "collectionReminders",
} as const satisfies Record<KeeplExportCollection, string>;

export function ExportImportClient() {
  const { user } = useAuth();
  const { t } = useI18n();
  const busy = useRef(false);
  const [previewing, setPreviewing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [started, setStarted] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [selection, setSelection] = useState<ImportSelection>({});
  const [previewQuery, setPreviewQuery] = useState("");
  const [expandedCollections, setExpandedCollections] = useState<
    Partial<Record<KeeplExportCollection, boolean>>
  >({});
  const [visibleCounts, setVisibleCounts] = useState<
    Partial<Record<KeeplExportCollection, number>>
  >({});
  const [status, setStatus] = useState<
    "idle" | "exported" | "preview" | "imported" | "error"
  >("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [photosMissing, setPhotosMissing] = useState(0);

  const issues = useMemo(
    () => (preview ? getImportIssues(preview.exportData, selection) : []),
    [preview, selection],
  );

  const duplicateIdSets = useMemo(() => {
    const sets = {} as Record<KeeplExportCollection, Set<string>>;
    for (const collection of getExportCollections()) {
      sets[collection] = new Set<string>();
    }
    if (preview) {
      for (const duplicate of preview.duplicates) {
        sets[duplicate.collection].add(duplicate.id);
      }
    }
    return sets;
  }, [preview]);

  const selectedIdSets = useMemo(() => {
    const sets = {} as Record<KeeplExportCollection, Set<string>>;
    for (const collection of getExportCollections()) {
      const ids =
        selection[collection] ??
        (preview
          ? preview.exportData.collections[collection].map(
              (record) => record.id,
            )
          : []);
      sets[collection] = new Set(ids);
    }
    return sets;
  }, [preview, selection]);

  const selectedCount = useMemo(() => {
    if (!preview) {
      return 0;
    }

    return getExportCollections().reduce(
      (count, collection) => count + selectedIdSets[collection].size,
      0,
    );
  }, [preview, selectedIdSets]);

  const normalizedFilter = normalizeSearchText(previewQuery);

  async function handleExport() {
    if (!user) {
      return;
    }

    setExporting(true);
    setStatus("idle");
    setErrorMessage("");

    try {
      const { data, missing } = await addPhotoFiles(
        await exportKeeplData(user.uid),
      );
      setPhotosMissing(missing);
      const blob = new Blob([serializeKeeplExport(data)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `keepl-export-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("exported");
    } catch {
      setStatus("error");
      setErrorMessage(t("exportImportPage", "exportError"));
    } finally {
      setExporting(false);
    }
  }

  async function handleFileChange(file: File | null) {
    if (!file || !user || busy.current || started) {
      return;
    }

    busy.current = true;
    setPreviewing(true);
    setProgress(0);
    setStatus("idle");
    setErrorMessage("");
    setPreview(null);
    setSelection({});
    setPreviewQuery("");
    setExpandedCollections({});
    setVisibleCounts({});

    try {
      const parsed = parseKeeplImportJson(await file.text());
      const nextPreview = await previewKeeplImport(user.uid, parsed);
      const totalRecords = getExportCollections().reduce(
        (sum, collection) =>
          sum + nextPreview.exportData.collections[collection].length,
        0,
      );
      const defaultExpanded: Partial<Record<KeeplExportCollection, boolean>> =
        {};
      if (totalRecords <= AUTO_EXPAND_LIMIT) {
        for (const collection of getExportCollections()) {
          if (nextPreview.exportData.collections[collection].length > 0) {
            defaultExpanded[collection] = true;
          }
        }
      }
      setPreview(nextPreview);
      setSelection(buildDefaultSelection(nextPreview));
      setExpandedCollections(defaultExpanded);
      setStatus("preview");
    } catch (error) {
      const limit = error instanceof ImportLimitError ? error : null;
      setStatus("error");
      setErrorMessage(
        limit
          ? t("exportImportPage", "importLimitError", {
              collection: t(
                "exportImportPage",
                collectionLabelKeys[limit.collection],
              ),
              record: limit.record,
              field: limit.field,
              max: limit.max,
            })
          : t("exportImportPage", "importValidationError"),
      );
    } finally {
      busy.current = false;
      setPreviewing(false);
    }
  }

  async function handleImport() {
    if (!user || !preview || busy.current || issues.length > 0) {
      return;
    }

    busy.current = true;
    setImporting(true);
    setStarted(true);
    setStatus("idle");
    setErrorMessage("");

    try {
      await importKeeplData(
        user.uid,
        preview.exportData,
        selection,
        setProgress,
      );
      setStatus("imported");
      setStarted(false);
      setPreview(null);
      setSelection({});
      setPreviewQuery("");
      setExpandedCollections({});
      setVisibleCounts({});
    } catch {
      setStatus("error");
      setErrorMessage(t("exportImportPage", "importError"));
    } finally {
      busy.current = false;
      setImporting(false);
    }
  }

  function toggleCollection(
    collection: KeeplExportCollection,
    checked: boolean,
  ) {
    if (!preview) {
      return;
    }

    const duplicateIds = duplicateIdSets[collection];

    setSelection((current) => ({
      ...current,
      [collection]: checked
        ? preview.exportData.collections[collection]
            .map((record) => record.id)
            .filter((id) => !duplicateIds.has(id))
        : [],
    }));
  }

  function toggleExpanded(collection: KeeplExportCollection) {
    setExpandedCollections((current) => ({
      ...current,
      [collection]: !current[collection],
    }));
  }

  const nonEmptyCollections = useMemo(
    () =>
      preview
        ? getExportCollections().filter(
            (collection) =>
              preview.exportData.collections[collection].length > 0,
          )
        : [],
    [preview],
  );

  const filteredByCollection = useMemo(() => {
    const result = {} as Record<
      KeeplExportCollection,
      ImportPreview["exportData"]["collections"][KeeplExportCollection]
    >;
    for (const collection of getExportCollections()) {
      const records = preview ? preview.exportData.collections[collection] : [];
      result[collection] = normalizedFilter
        ? records.filter((record) =>
            normalizeSearchText(
              `${getRecordLabel(record)} ${record.id}`,
            ).includes(normalizedFilter),
          )
        : records;
    }
    return result;
  }, [normalizedFilter, preview]);

  const totalMatchingFiltered = useMemo(
    () =>
      nonEmptyCollections.reduce(
        (sum, collection) => sum + filteredByCollection[collection].length,
        0,
      ),
    [filteredByCollection, nonEmptyCollections],
  );

  return (
    <div className="space-y-5">
      <section className="rounded-lg border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <Download
            className="mt-0.5 size-5 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">
              {t("exportImportPage", "exportTitle")}
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {t("exportImportPage", "exportDescription")}
            </p>
            <Button
              type="button"
              onClick={handleExport}
              disabled={exporting || !user}
              className="mt-4 gap-2"
            >
              <FileJson className="size-4" aria-hidden="true" />
              {exporting
                ? t("exportImportPage", "exporting")
                : t("exportImportPage", "downloadJson")}
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-lg border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <Upload
            className="mt-0.5 size-5 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">
              {t("exportImportPage", "importTitle")}
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {t("exportImportPage", "importDescription")}
            </p>
            <label className="mt-4 inline-flex h-10 cursor-pointer items-center rounded-lg border bg-card px-4 text-sm font-medium hover:bg-muted">
              {t("exportImportPage", "chooseFile")}
              <input
                type="file"
                disabled={importing || previewing || started}
                accept="application/json,.json"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  event.target.value = "";
                  void handleFileChange(file);
                }}
              />
            </label>
          </div>
        </div>
      </section>

      {preview ? (
        <section className="rounded-lg border bg-card p-5 shadow-sm">
          <h2 className="font-semibold">
            {t("exportImportPage", "previewTitle")}
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            {t("exportImportPage", "previewDescription", {
              count: selectedCount,
            })}
            {preview.exportData.photoFiles
              ? ` ${t("exportImportPage", "photosInFile", {
                  count: Object.keys(preview.exportData.photoFiles).length,
                })}`
              : null}
          </p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {getExportCollections().map((collection) => {
              const records = preview.exportData.collections[collection];
              const selectedInCollection = selectedIdSets[collection].size;
              const duplicateCount = duplicateIdSets[collection].size;

              return (
                <label
                  key={collection}
                  className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"
                >
                  <span>
                    <span className="font-medium">
                      {t("exportImportPage", collectionLabelKeys[collection])}
                    </span>
                    <span className="block text-muted-foreground">
                      {t("exportImportPage", "recordCount", {
                        count: records.length,
                      })}
                      {duplicateCount > 0
                        ? ` · ${t("exportImportPage", "duplicateCount", { count: duplicateCount })}`
                        : ""}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={selectedInCollection > 0}
                    disabled={records.length === 0 || importing || started}
                    onChange={(event) =>
                      toggleCollection(collection, event.target.checked)
                    }
                  />
                </label>
              );
            })}
          </div>
          <p className="mt-4 text-sm">
            {t("exportImportPage", "restorePolicy")}
          </p>

          {nonEmptyCollections.length > 0 ? (
            <div className="mt-4 space-y-3">
              <label className="relative block">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  value={previewQuery}
                  onChange={(event) => setPreviewQuery(event.target.value)}
                  aria-label={t("exportImportPage", "filterRecords")}
                  placeholder={t("exportImportPage", "filterRecords")}
                  className="h-10 w-full rounded-lg border bg-card pl-9 pr-3 text-sm outline-none transition focus:border-primary focus:ring-3 focus:ring-ring/30"
                />
              </label>

              {normalizedFilter && totalMatchingFiltered === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("exportImportPage", "noMatchingRecords")}
                </p>
              ) : (
                <div className="space-y-2">
                  {nonEmptyCollections.map((collection) => {
                    const allRecords =
                      preview.exportData.collections[collection];
                    const matchingRecords = filteredByCollection[collection];
                    if (normalizedFilter && matchingRecords.length === 0) {
                      return null;
                    }

                    const isExpanded = Boolean(
                      normalizedFilter || expandedCollections[collection],
                    );
                    const limit = visibleCounts[collection] ?? RECORD_PAGE_SIZE;
                    const visibleRecords = isExpanded
                      ? matchingRecords.slice(0, limit)
                      : [];
                    const remaining =
                      matchingRecords.length - visibleRecords.length;
                    const selectedSet = selectedIdSets[collection];
                    const duplicateSet = duplicateIdSets[collection];

                    return (
                      <div key={collection} className="rounded-lg border">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpanded(collection)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-medium hover:bg-muted/50"
                        >
                          <span className="flex items-center gap-2">
                            {isExpanded ? (
                              <ChevronDown
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronRight
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                            )}
                            <span>
                              {t(
                                "exportImportPage",
                                collectionLabelKeys[collection],
                              )}
                            </span>
                            <span className="text-xs font-normal text-muted-foreground">
                              (
                              {t("exportImportPage", "selectedOfTotal", {
                                selected: selectedSet.size,
                                total: allRecords.length,
                              })}
                              )
                            </span>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {isExpanded
                              ? t("exportImportPage", "hideRecords")
                              : t("exportImportPage", "showRecords", {
                                  count: matchingRecords.length,
                                })}
                          </span>
                        </button>

                        {isExpanded ? (
                          <div className="space-y-2 border-t px-3 py-2.5">
                            {visibleRecords.map((record) => (
                              <label
                                key={`${collection}/${record.id}`}
                                className="flex gap-2 text-sm"
                              >
                                <input
                                  type="checkbox"
                                  disabled={importing || previewing || started}
                                  checked={selectedSet.has(record.id)}
                                  onChange={(event) =>
                                    setSelection((current) => ({
                                      ...current,
                                      [collection]: event.target.checked
                                        ? [
                                            ...(current[collection] ?? []),
                                            record.id,
                                          ]
                                        : (current[collection] ?? []).filter(
                                            (id) => id !== record.id,
                                          ),
                                    }))
                                  }
                                />
                                <span>
                                  {t(
                                    "exportImportPage",
                                    collectionLabelKeys[collection],
                                  )}
                                  : {getRecordLabel(record)} ({record.id})
                                  {duplicateSet.has(record.id)
                                    ? ` - ${t("exportImportPage", "candidate")}`
                                    : ""}
                                </span>
                              </label>
                            ))}

                            {remaining > 0 ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setVisibleCounts((current) => ({
                                    ...current,
                                    [collection]: limit + RECORD_PAGE_SIZE,
                                  }))
                                }
                              >
                                {t("exportImportPage", "showMoreRecords", {
                                  count: Math.min(remaining, RECORD_PAGE_SIZE),
                                })}
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {issues.length > 0 ? (
            <div role="alert" className="mt-4 text-sm text-warning">
              <p>{t("exportImportPage", "dependencies")}</p>
              <ul>
                {issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <p role="status" className="mt-3 text-sm">
            {t("exportImportPage", "progress", {
              count: progress,
              total: selectedCount,
            })}
          </p>
          <Button
            type="button"
            onClick={handleImport}
            disabled={
              importing ||
              selectedCount === 0 ||
              issues.length > 0 ||
              status === "imported"
            }
            className="mt-4 gap-2"
          >
            <CheckCircle2 className="size-4" aria-hidden="true" />
            {importing
              ? t("exportImportPage", "importing")
              : t("exportImportPage", "confirmImport")}
          </Button>
        </section>
      ) : null}

      {status === "exported" ? (
        <p role="status" className="text-sm text-success">
          {photosMissing
            ? t("exportImportPage", "exportPhotosMissing", {
                count: photosMissing,
              })
            : t("exportImportPage", "exportSuccess")}
        </p>
      ) : null}
      {status === "imported" ? (
        <p role="status" className="text-sm text-success">
          {t("exportImportPage", "importSuccess")}
        </p>
      ) : null}
      {status === "error" ? (
        <p role="alert" className="text-sm text-warning">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}

function getRecordLabel(record: Record<string, unknown>): string {
  return String(
    record.displayName ?? record.name ?? record.title ?? record.id ?? "",
  );
}

function buildDefaultSelection(preview: ImportPreview): ImportSelection {
  return Object.fromEntries(
    getExportCollections().map((collection) => {
      const duplicateIds = new Set(
        preview.duplicates
          .filter((duplicate) => duplicate.collection === collection)
          .map((duplicate) => duplicate.id),
      );

      return [
        collection,
        preview.exportData.collections[collection]
          .map((record) => record.id)
          .filter((id) => !duplicateIds.has(id)),
      ];
    }),
  );
}
