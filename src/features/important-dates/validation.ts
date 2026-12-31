import { flexibleDateFromInput } from "@/lib/dates/flexible-date";
import {
  defaultTooLong,
  fieldLimits,
  type LimitMessage,
} from "@/lib/field-limits";
import { z } from "zod";

export const reminderPresetValues = [
  "none",
  "0",
  "1",
  "7",
  "14",
  "30",
] as const;

export const createDateSchema = (messages: {
  validationTitle: string;
  validationDate: string;
  tooLong?: LimitMessage;
}) => {
  const limits = fieldLimits.importantDates;
  const tooLong = messages.tooLong ?? defaultTooLong;
  return z
    .object({
      title: z
        .string()
        .trim()
        .min(1, messages.validationTitle)
        .max(limits.title, tooLong(limits.title)),
      date: z.string().min(1, messages.validationDate),
      includeYear: z.boolean(),
      kind: z.enum(["birthday", "anniversary", "holiday", "custom"]),
      repeatsAnnually: z.boolean(),
      reminderPreset: z.enum(reminderPresetValues),
      notes: z
        .string()
        .trim()
        .max(limits.notes, tooLong(limits.notes))
        .optional(),
    })
    .refine(
      (values) =>
        Boolean(flexibleDateFromInput(values.date, values.includeYear)),
      { message: messages.validationDate, path: ["date"] },
    );
};
