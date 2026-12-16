import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_ROLES = [
  { id: 1, name: "user", description: "Standard user access" },
  {
    id: 2,
    name: "content_admin",
    description: "Content Administrator for managing opportunities",
  },
  {
    id: 3,
    name: "system_admin",
    description: "Full system administrator access",
  },
] as const;

const MARITAL_STATUSES = [
  { nameEn: "Single", nameAr: "أعزب", sortOrder: 1 },
  { nameEn: "Married", nameAr: "متزوج", sortOrder: 2 },
  { nameEn: "Divorced", nameAr: "مطلق", sortOrder: 3 },
  { nameEn: "Widowed", nameAr: "أرمل", sortOrder: 4 },
] as const;

const EDUCATION_LEVELS = [
  {
    code: "high_school",
    nameEn: "High School",
    nameAr: "ثانوية عامة",
    sortOrder: 1,
  },
  { code: "diploma", nameEn: "Diploma", nameAr: "دبلوم", sortOrder: 2 },
  {
    code: "bachelor",
    nameEn: "Bachelor's Degree",
    nameAr: "بكالوريوس",
    sortOrder: 3,
  },
  {
    code: "master",
    nameEn: "Master's Degree",
    nameAr: "ماجستير",
    sortOrder: 4,
  },
  { code: "phd", nameEn: "Doctorate (PhD)", nameAr: "دكتوراه", sortOrder: 5 },
  { code: "other", nameEn: "Other", nameAr: "أخرى", sortOrder: 6 },
] as const;

const SPECIAL_STATUSES = [
  { nameEn: "Refugee", nameAr: "لاجئ", sortOrder: 1 },
  { nameEn: "Orphan", nameAr: "يتيم", sortOrder: 2 },
  {
    nameEn: "Person with Disability",
    nameAr: "ذوي الاحتياجات الخاصة",
    sortOrder: 3,
  },
  {
    nameEn: "First-Generation Student",
    nameAr: "طالب الجيل الأول",
    sortOrder: 4,
  },
] as const;

const STANDARDIZED_TESTS = [
  {
    nameEn: "IELTS",
    nameAr: "آيلتس",
    minScore: 0,
    maxScore: 9,
    scoreStep: 0.5,
    sortOrder: 1,
  },
  {
    nameEn: "TOEFL iBT",
    nameAr: "توفل",
    minScore: 0,
    maxScore: 120,
    scoreStep: 1,
    sortOrder: 2,
  },
  {
    nameEn: "GRE",
    nameAr: "جي آر إي",
    minScore: 260,
    maxScore: 340,
    scoreStep: 1,
    sortOrder: 3,
  },
  {
    nameEn: "SAT",
    nameAr: "سات",
    minScore: 400,
    maxScore: 1600,
    scoreStep: 10,
    sortOrder: 4,
  },
  {
    nameEn: "Duolingo",
    nameAr: "ديولينغو",
    minScore: 10,
    maxScore: 160,
    scoreStep: 5,
    sortOrder: 5,
  },
  {
    nameEn: "PTE Academic",
    nameAr: "بيرسون للغة الإنجليزية",
    minScore: 10,
    maxScore: 90,
    scoreStep: 1,
    sortOrder: 6,
  },
] as const;

const LANGUAGES_MASTER = [
  { nameEn: "Arabic", nameAr: "العربية", isoCode: "ar", sortOrder: 1 },
  { nameEn: "English", nameAr: "الإنجليزية", isoCode: "en", sortOrder: 2 },
  { nameEn: "French", nameAr: "الفرنسية", isoCode: "fr", sortOrder: 3 },
  { nameEn: "Spanish", nameAr: "الإسبانية", isoCode: "es", sortOrder: 4 },
  { nameEn: "German", nameAr: "الألمانية", isoCode: "de", sortOrder: 5 },
  { nameEn: "Turkish", nameAr: "التركية", isoCode: "tr", sortOrder: 6 },
  { nameEn: "Chinese", nameAr: "الصينية", isoCode: "zh", sortOrder: 7 },
  { nameEn: "Hindi", nameAr: "الهندية", isoCode: "hi", sortOrder: 8 },
  { nameEn: "Portuguese", nameAr: "البرتغالية", isoCode: "pt", sortOrder: 9 },
  { nameEn: "Russian", nameAr: "الروسية", isoCode: "ru", sortOrder: 10 },
  { nameEn: "Japanese", nameAr: "اليابانية", isoCode: "ja", sortOrder: 11 },
  { nameEn: "Korean", nameAr: "الكورية", isoCode: "ko", sortOrder: 12 },
  { nameEn: "Italian", nameAr: "الإيطالية", isoCode: "it", sortOrder: 13 },
  { nameEn: "Persian", nameAr: "الفارسية", isoCode: "fa", sortOrder: 14 },
  { nameEn: "Hebrew", nameAr: "العبرية", isoCode: "he", sortOrder: 15 },
  { nameEn: "Urdu", nameAr: "الأردية", isoCode: "ur", sortOrder: 16 },
  { nameEn: "Bengali", nameAr: "البنغالية", isoCode: "bn", sortOrder: 17 },
  { nameEn: "Dutch", nameAr: "الهولندية", isoCode: "nl", sortOrder: 18 },
  { nameEn: "Polish", nameAr: "البولندية", isoCode: "pl", sortOrder: 19 },
  { nameEn: "Swedish", nameAr: "السويدية", isoCode: "sv", sortOrder: 20 },
] as const;

const PROFICIENCY_LEVELS = [
  { nameEn: "Beginner", nameAr: "مبتدئ", sortOrder: 1 },
  { nameEn: "Intermediate", nameAr: "متوسط", sortOrder: 2 },
  { nameEn: "Advanced", nameAr: "متقدم", sortOrder: 3 },
  { nameEn: "Fluent", nameAr: "طليق", sortOrder: 4 },
  { nameEn: "Native", nameAr: "اللغة الأم", sortOrder: 5 },
] as const;

const DOCUMENT_TYPES = [
  { nameEn: "Academic Transcript", nameAr: "كشف الدرجات", sortOrder: 1 },
  { nameEn: "Passport Copy", nameAr: "نسخة من جواز السفر", sortOrder: 2 },
  { nameEn: "Recommendation Letter", nameAr: "خطاب توصية", sortOrder: 3 },
  { nameEn: "CV", nameAr: "السيرة الذاتية", sortOrder: 4 },
  { nameEn: "Personal Statement", nameAr: "بيان شخصي", sortOrder: 5 },
  { nameEn: "Certificate", nameAr: "شهادة", sortOrder: 6 },
] as const;

const NOTIFICATION_TYPES = [
  {
    code: "DRAFT_FINALIZED",
    nameEn: "Draft Finalized",
    nameAr: "تم اعتماد المسودة",
    sortOrder: 1,
  },
  {
    code: "AI_SUGGESTION_READY",
    nameEn: "AI Suggestion Ready",
    nameAr: "اقتراح الذكاء الاصطناعي جاهز",
    sortOrder: 2,
  },
  {
    code: "INVITATION_ACCEPTED",
    nameEn: "Invitation Accepted",
    nameAr: "تم قبول الدعوة",
    sortOrder: 3,
  },
  {
    code: "DOCUMENT_APPROVED",
    nameEn: "Document Approved",
    nameAr: "تمت الموافقة على المستند",
    sortOrder: 4,
  },
] as const;

interface OpportunityTypeRow {
  code: string;
  nameEn: string;
  nameAr: string;
  isActive: boolean;
}

function loadOpportunityTypes(): OpportunityTypeRow[] {
  const filePath = path.resolve(__dirname, "../../data/opportunity-types.json");
  return JSON.parse(readFileSync(filePath, "utf8")) as OpportunityTypeRow[];
}

/**
 * Idempotently seeds all core baseline taxonomies and opportunity types.
 * Never creates dev/test user accounts.
 */
export async function seedTaxonomies(prisma: PrismaClient): Promise<void> {
  const opportunityTypes = loadOpportunityTypes();

  await prisma.$transaction(async (tx) => {
    for (const role of DEFAULT_ROLES) {
      await tx.roles.upsert({
        where: { id: role.id },
        update: { name: role.name, description: role.description },
        create: { id: role.id, name: role.name, description: role.description },
      });
    }

    for (const ms of MARITAL_STATUSES) {
      await tx.maritalStatuses.upsert({
        where: { nameEn: ms.nameEn },
        update: { nameAr: ms.nameAr, sortOrder: ms.sortOrder },
        create: { ...ms },
      });
    }

    for (const el of EDUCATION_LEVELS) {
      await tx.educationLevel.upsert({
        where: { code: el.code },
        update: { nameEn: el.nameEn, nameAr: el.nameAr, sortOrder: el.sortOrder },
        create: { ...el },
      });
    }

    for (const ss of SPECIAL_STATUSES) {
      await tx.specialStatuses.upsert({
        where: { nameEn: ss.nameEn },
        update: { nameAr: ss.nameAr, sortOrder: ss.sortOrder },
        create: { ...ss },
      });
    }

    for (const st of STANDARDIZED_TESTS) {
      await tx.standardizedTests.upsert({
        where: { nameEn: st.nameEn },
        update: {
          nameAr: st.nameAr,
          minScore: st.minScore,
          maxScore: st.maxScore,
          scoreStep: st.scoreStep,
          sortOrder: st.sortOrder,
        },
        create: { ...st },
      });
    }

    for (const lm of LANGUAGES_MASTER) {
      await tx.languagesMaster.upsert({
        where: { nameEn: lm.nameEn },
        update: {
          nameAr: lm.nameAr,
          isoCode: lm.isoCode,
          sortOrder: lm.sortOrder,
        },
        create: { ...lm },
      });
    }

    for (const pl of PROFICIENCY_LEVELS) {
      await tx.proficiencyLevels.upsert({
        where: { nameEn: pl.nameEn },
        update: { nameAr: pl.nameAr, sortOrder: pl.sortOrder },
        create: { ...pl },
      });
    }

    for (const dt of DOCUMENT_TYPES) {
      await tx.documentTypes.upsert({
        where: { nameEn: dt.nameEn },
        update: { nameAr: dt.nameAr, sortOrder: dt.sortOrder },
        create: { ...dt },
      });
    }

    for (const nt of NOTIFICATION_TYPES) {
      await tx.notificationTypes.upsert({
        where: { code: nt.code },
        update: { nameEn: nt.nameEn, nameAr: nt.nameAr, sortOrder: nt.sortOrder },
        create: { ...nt },
      });
    }

    for (const ot of opportunityTypes) {
      await tx.opportunityType.upsert({
        where: { code: ot.code },
        update: { nameEn: ot.nameEn, nameAr: ot.nameAr, isActive: ot.isActive },
        create: {
          code: ot.code,
          nameEn: ot.nameEn,
          nameAr: ot.nameAr,
          isActive: ot.isActive,
        },
      });
    }
  });
}
