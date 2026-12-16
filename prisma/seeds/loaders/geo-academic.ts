import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, "../../data");

interface CountryRow {
  id: string;
  nameEn: string;
  nameAr: string;
  nationalityNameEn: string | null;
  nationalityNameAr: string | null;
  isoCode: string | null;
  isoCode2: string | null;
  regionEn: string | null;
  regionAr: string | null;
  phoneCode: string | null;
  flagEmoji: string | null;
  externalSourceId: string | null;
  isActive: boolean;
  sortOrder: number;
}

interface CityRow {
  id: string;
  nameEn: string;
  nameAr: string;
  countryId: string;
  isActive: boolean;
  sortOrder: number;
}

interface InstitutionRow {
  id: string;
  nameEn: string;
  nameAr: string;
  shortNameEn: string | null;
  shortNameAr: string | null;
  countryId: string | null;
  cityId: string | null;
  type: string | null;
  websiteUrl: string | null;
  externalSourceId: string | null;
  isActive: boolean;
  sortOrder: number;
}

interface MajorCategoryRow {
  id: string;
  nameEn: string;
  nameAr: string;
  isActive: boolean;
  sortOrder: number;
}

interface MajorRow {
  id: string;
  nameEn: string;
  nameAr: string;
  categoryId: string | null;
  externalSourceId: string | null;
  isActive: boolean;
  sortOrder: number;
}

function readJson<T>(filename: string): T {
  return JSON.parse(readFileSync(path.join(DATA_DIR, filename), "utf8")) as T;
}

/**
 * Idempotently seeds geographic and academic reference datasets from
 * `prisma/data/*.json` in parent-before-child order inside bounded transactions.
 */
export async function seedGeoAcademic(prisma: PrismaClient): Promise<void> {
  const countries = readJson<CountryRow[]>("countries.json");
  const cities = readJson<CityRow[]>("cities.json");
  const institutions = readJson<InstitutionRow[]>("institutions.json");
  const majorCategories = readJson<MajorCategoryRow[]>("major-categories.json");
  const majors = readJson<MajorRow[]>("majors.json");

  await prisma.$transaction(async (tx) => {
    for (const country of countries) {
      await tx.countries.upsert({
        where: { id: country.id },
        update: {
          nameEn: country.nameEn,
          nameAr: country.nameAr,
          nationalityNameEn: country.nationalityNameEn,
          nationalityNameAr: country.nationalityNameAr,
          isoCode: country.isoCode,
          isoCode2: country.isoCode2,
          regionEn: country.regionEn,
          regionAr: country.regionAr,
          phoneCode: country.phoneCode,
          flagEmoji: country.flagEmoji,
          externalSourceId: country.externalSourceId,
          isActive: country.isActive,
          sortOrder: country.sortOrder,
        },
        create: country,
      });
    }

    for (const city of cities) {
      await tx.cities.upsert({
        where: { id: city.id },
        update: {
          nameEn: city.nameEn,
          nameAr: city.nameAr,
          countryId: city.countryId,
          isActive: city.isActive,
          sortOrder: city.sortOrder,
        },
        create: city,
      });
    }

    for (const institution of institutions) {
      await tx.institutions.upsert({
        where: { id: institution.id },
        update: {
          nameEn: institution.nameEn,
          nameAr: institution.nameAr,
          shortNameEn: institution.shortNameEn,
          shortNameAr: institution.shortNameAr,
          countryId: institution.countryId,
          cityId: institution.cityId,
          type: institution.type,
          websiteUrl: institution.websiteUrl,
          externalSourceId: institution.externalSourceId,
          isActive: institution.isActive,
          sortOrder: institution.sortOrder,
        },
        create: institution,
      });
    }
  });

  await prisma.$transaction(async (tx) => {
    for (const category of majorCategories) {
      await tx.majorCategories.upsert({
        where: { id: category.id },
        update: {
          nameEn: category.nameEn,
          nameAr: category.nameAr,
          isActive: category.isActive,
          sortOrder: category.sortOrder,
        },
        create: category,
      });
    }

    for (const major of majors) {
      await tx.majors.upsert({
        where: { id: major.id },
        update: {
          nameEn: major.nameEn,
          nameAr: major.nameAr,
          categoryId: major.categoryId,
          externalSourceId: major.externalSourceId,
          isActive: major.isActive,
          sortOrder: major.sortOrder,
        },
        create: major,
      });
    }
  });
}
