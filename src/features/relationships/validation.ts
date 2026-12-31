import {
  defaultTooLong,
  fieldLimits,
  type LimitMessage,
} from "@/lib/field-limits";
import { z } from "zod";

export const createRelationshipSchema = (messages: {
  validationPerson: string;
  validationLabel: string;
  tooLong?: LimitMessage;
}) => {
  const limits = fieldLimits.relationships;
  const tooLong = messages.tooLong ?? defaultTooLong;
  return z.object({
    otherPersonId: z.string().min(1, messages.validationPerson),
    label: z
      .string()
      .trim()
      .min(1, messages.validationLabel)
      .max(limits.label, tooLong(limits.label)),
    inverseLabel: z
      .string()
      .trim()
      .max(limits.inverseLabel, tooLong(limits.inverseLabel))
      .optional(),
    notes: z
      .string()
      .trim()
      .max(limits.notes, tooLong(limits.notes))
      .optional(),
  });
};
