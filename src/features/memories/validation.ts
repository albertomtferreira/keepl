import {
  defaultTooLong,
  defaultTooMany,
  fieldLimits,
  type LimitMessage,
} from "@/lib/field-limits";
import { z } from "zod";

export function parseTags(value = "") {
  return [
    ...new Set(
      value
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ];
}

export function createMemorySchema(
  messages: {
    titleRequired: string;
    startDateRequired: string;
    endDateAfterStart: string;
    tooLong?: LimitMessage;
    tooMany?: LimitMessage;
  } = {
    titleRequired: "Title is required",
    startDateRequired: "Start date is required",
    endDateAfterStart: "End date must be after the start date",
  },
) {
  const limits = fieldLimits.memories;
  const tooLong = messages.tooLong ?? defaultTooLong;
  const tooMany = messages.tooMany ?? defaultTooMany;
  return z
    .object({
      title: z
        .string()
        .trim()
        .min(1, messages.titleRequired)
        .max(limits.title, tooLong(limits.title)),
      startDate: z.string().min(1, messages.startDateRequired),
      endDate: z.string().optional(),
      location: z
        .string()
        .trim()
        .max(limits.location, tooLong(limits.location))
        .optional(),
      description: z
        .string()
        .trim()
        .max(limits.description, tooLong(limits.description))
        .optional(),
      tags: z
        .string()
        .trim()
        .optional()
        .refine(
          (value) => parseTags(value).length <= limits.tags,
          tooMany(limits.tags),
        ),
    })
    .refine((values) => !values.endDate || values.endDate >= values.startDate, {
      message: messages.endDateAfterStart,
      path: ["endDate"],
    });
}
