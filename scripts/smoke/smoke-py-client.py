"""Smoke verification for generated prisma-client-py models (no DB connection required)."""

from prisma import Prisma
from prisma.models import (
    ApiKey,
    CleaningResult,
    MatchScore,
    Opportunity,
    OpportunityCleaningState,
    RawGrantDetail,
    Source,
)


def main() -> None:
    required_models = [
        Source,
        RawGrantDetail,
        Opportunity,
        OpportunityCleaningState,
        CleaningResult,
        MatchScore,
        ApiKey,
    ]
    assert all(model is not None for model in required_models)
    client = Prisma()
    assert hasattr(client, "source")
    assert hasattr(client, "rawgrantdetail")
    assert hasattr(client, "opportunity")
    assert hasattr(client, "opportunitycleaningstate")
    assert hasattr(client, "cleaningresult")
    assert hasattr(client, "matchscore")
    assert hasattr(client, "apikey")
    print("Python Prisma client smoke import passed:", [m.__name__ for m in required_models])


if __name__ == "__main__":
    main()
