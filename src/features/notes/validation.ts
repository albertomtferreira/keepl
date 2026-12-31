import {
  defaultTooLong,
  fieldLimits,
  type LimitMessage,
} from "@/lib/field-limits";
import { z } from "zod";

export const createNoteSchema = (messages: {
  validationBody: string;
  tooLong?: LimitMessage;
}) => {
  const limits = fieldLimits.personNotes;
  const tooLong = messages.tooLong ?? defaultTooLong;
  return z.object({
    title: z
      .string()
      .trim()
      .max(limits.title, tooLong(limits.title))
      .optional(),
    body: z
      .string()
      .trim()
      .min(1, messages.validationBody)
      .max(limits.body, tooLong(limits.body)),
    pinned: z.boolean(),
  });
};
