import type { Prisma, PrismaClient } from "@prisma/client";

interface SystemSettingSeed {
  key: string;
  value: Prisma.InputJsonValue;
  description: string;
}

const SYSTEM_SETTINGS: SystemSettingSeed[] = [
  { key: "matching.threshold", value: 60, description: "Matching threshold" },
  {
    key: "profile.weight_personal_identity",
    value: 18,
    description: "Weight for personal identity",
  },
  {
    key: "profile.weight_location_origin",
    value: 15,
    description: "Weight for location and origin",
  },
  {
    key: "profile.weight_education",
    value: 35,
    description: "Weight for education",
  },
  {
    key: "profile.weight_languages",
    value: 10,
    description: "Weight for languages",
  },
  { key: "profile.weight_tests", value: 7, description: "Weight for tests" },
  {
    key: "profile.weight_preferences_statuses",
    value: 15,
    description: "Weight for preferences and statuses",
  },
  {
    key: "profile.max_educations",
    value: 5,
    description: "Max education records",
  },
  {
    key: "profile.max_languages",
    value: 10,
    description: "Max language records",
  },
  {
    key: "profile.max_test_results",
    value: 10,
    description: "Max test result records",
  },
  {
    key: "profile.max_target_degrees",
    value: 5,
    description: "Max target degrees",
  },
  {
    key: "profile.max_target_majors",
    value: 10,
    description: "Max target majors",
  },
  {
    key: "profile.max_target_institutions",
    value: 10,
    description: "Max target institutions",
  },
  {
    key: "profile.max_bio_length",
    value: 1000,
    description: "Max bio length",
  },
  {
    key: "profile.max_experiences",
    value: 10,
    description: "Maximum number of experience entries per profile",
  },
  {
    key: "documents.max_size_bytes",
    value: 10485760,
    description: "Max document size in bytes",
  },
  {
    key: "documents.allowed_mime_types",
    value: [
      "application/pdf",
      "image/jpeg",
      "image/png",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    description: "Allowed document MIME types",
  },
  {
    key: "auth.registration_enabled",
    value: true,
    description: "Whether public self-registration is enabled",
  },
  {
    key: "auth.allowed_email_domains",
    value: [],
    description:
      "List of allowed email domains for public registration (empty for any domain)",
  },
  {
    key: "cleaning_worker_concurrency",
    value: 4,
    description:
      "Number of concurrent AI cleaning workers processing raw grant details",
  },
];

/**
 * Idempotently inserts baseline system_settings using ON CONFLICT DO NOTHING
 * semantics (`update: {}`) so runtime-tuned values are never overwritten.
 */
export async function seedSystemSettings(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction(async (tx) => {
    for (const setting of SYSTEM_SETTINGS) {
      await tx.systemSettings.upsert({
        where: { key: setting.key },
        update: {},
        create: {
          key: setting.key,
          value: setting.value,
          description: setting.description,
        },
      });
    }
  });
}
