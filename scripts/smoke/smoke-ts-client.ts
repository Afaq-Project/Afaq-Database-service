import {
  CleaningProcessingStatus,
  OpportunityPublicationStatus,
  PrismaClient,
  type CleaningResult,
  type MatchScore,
  type Opportunity,
  type OpportunityCleaningState,
  type RawGrantDetail,
  type Source,
  type Users,
} from "@prisma/client";

export type SmokeContractTypes = {
  user: Users;
  opportunity: Opportunity;
  cleaningState: OpportunityCleaningState;
  cleaningResult: CleaningResult;
  matchScore: MatchScore;
  source: Source;
  rawGrantDetail: RawGrantDetail;
};

export function verifyClientTypes(prisma: PrismaClient): void {
  // Compile-time type checks for Core + Feature 3 + Scraping + Matching models
  void prisma.users.findFirst({
    select: {
      id: true,
      email: true,
      reviewedOpportunities: { select: { id: true } },
      matchScores: { select: { scorePct: true } },
    },
  });

  void prisma.opportunity.findMany({
    where: {
      publicationStatus: OpportunityPublicationStatus.PUBLISHED,
    },
    include: {
      opportunityType: true,
      countries: true,
      cities: true,
      educationLevels: true,
      majors: true,
      specialStatuses: true,
      savedBy: true,
      matchScores: true,
    },
  });

  void prisma.opportunityCleaningState.findMany({
    where: {
      processingStatus: CleaningProcessingStatus.PENDING,
    },
  });

  void prisma.savedOpportunities.findFirst({
    include: {
      opportunity: true,
      user: true,
    },
  });
}

console.log("TypeScript PrismaClient smoke typecheck loaded successfully.");
