import { flexibleDateFromInput } from "@/lib/dates/flexible-date";
import {
  defaultTooLong,
  fieldLimits,
  type LimitMessage,
} from "@/lib/field-limits";
import { z } from "zod";
import { safeSocialProfileUrl } from "./social-profile";

export function createPersonSchema(
  messages: {
    firstNameRequired: string;
    validEmail: string;
    validBirthday?: string;
    socialPlatformRequired?: string;
    socialContactRequired?: string;
    socialUrlInvalid?: string;
    tooLong?: LimitMessage;
    fullNameTooLong?: LimitMessage;
  } = {
    firstNameRequired: "First name is required",
    validEmail: "Use a valid email",
  },
) {
  const limits = fieldLimits.people;
  const tooLong = messages.tooLong ?? defaultTooLong;
  return z
    .object({
      firstName: z
        .string()
        .trim()
        .min(1, messages.firstNameRequired)
        .max(limits.firstName, tooLong(limits.firstName)),
      lastName: z
        .string()
        .trim()
        .max(limits.lastName, tooLong(limits.lastName))
        .optional(),
      nickname: z
        .string()
        .trim()
        .max(limits.nickname, tooLong(limits.nickname))
        .optional(),
      birthday: z.string().optional(),
      includeBirthdayYear: z.boolean().optional(),
      phone: z.string().trim().optional(),
      email: z
        .string()
        .trim()
        .email(messages.validEmail)
        .or(z.literal(""))
        .optional(),
      phoneNumbers: z
        .array(
          z.object({
            label: z.string().trim().optional(),
            value: z.string().trim(),
            primary: z.boolean().optional(),
          }),
        )
        .optional(),
      emails: z
        .array(
          z.object({
            label: z.string().trim().optional(),
            value: z
              .string()
              .trim()
              .email(messages.validEmail)
              .or(z.literal("")),
            primary: z.boolean().optional(),
          }),
        )
        .optional(),
      socialProfiles: z
        .array(
          z
            .object({
              platform: z
                .string()
                .trim()
                .min(
                  1,
                  messages.socialPlatformRequired ?? "Enter a platform name",
                ),
              handle: z.string().trim().optional(),
              url: z
                .string()
                .trim()
                .optional()
                .refine(
                  (value) => !value || Boolean(safeSocialProfileUrl(value)),
                  messages.socialUrlInvalid ??
                    "Use a complete http:// or https:// profile URL",
                ),
            })
            .refine((profile) => Boolean(profile.handle || profile.url), {
              message:
                messages.socialContactRequired ??
                "Enter a username or profile URL",
              path: ["handle"],
            }),
        )
        .optional(),
    })
    .refine(
      (values) =>
        !values.birthday ||
        Boolean(
          flexibleDateFromInput(
            values.birthday,
            values.includeBirthdayYear ??
              Boolean(values.birthday.split("-")[0]),
          ),
        ),
      {
        message: messages.validBirthday ?? "Enter a valid date",
        path: ["birthday"],
      },
    )
    .superRefine((values, context) => {
      const nameLimit = limits.displayName;
      const parts = [values.firstName, values.lastName, values.nickname];
      if (
        personDisplayName(values).length > nameLimit &&
        parts.every((part) => (part ?? "").length <= limits.firstName)
      )
        context.addIssue({
          code: "custom",
          message: (messages.fullNameTooLong ?? tooLong)(nameLimit),
          path: ["firstName"],
        });
    });
}

export function personDisplayName(values: {
  firstName: string;
  lastName?: string;
  nickname?: string;
}) {
  const name = [values.firstName, values.lastName].filter(Boolean).join(" ");
  return values.nickname ? `${name} (${values.nickname})` : name;
}

export const personSchema = createPersonSchema();

export type PersonFormValues = z.infer<typeof personSchema>;
