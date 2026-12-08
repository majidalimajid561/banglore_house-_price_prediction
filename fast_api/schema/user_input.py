import logging

from pydantic import BaseModel, Field, field_validator

from config.config import VALID_LOCATIONS

# Set up logging to track when unknown locations appear
logger = logging.getLogger(__name__)


class BangaloreHouse(BaseModel):
    area_sqft: float = Field(..., gt=277, lt=20000, description="Total area in sq ft, above 277 and below 20000")
    bhk: int = Field(..., gt=0, lt=10, description="Number of bedrooms, 1 to 9")
    bath: int = Field(..., ge=0, lt=10, description="Number of bathrooms, 0 to 9")
    location: str = Field(..., description="Name of the neighbourhood")

    @field_validator("location")
    @classmethod
    def check_valid_location(cls, value: str) -> str:
        # Strip whitespace so tiny typing errors don't cause failures
        value = value.strip()
        if not value:
            raise ValueError("Location must not be empty")
        # Only warn when the place is really unknown (your old code warned every time)
        if value not in VALID_LOCATIONS:
            logger.warning(
                "'%s' is an unknown location. The ML pipeline will encode it as all zeros.",
                value,
            )
        return value