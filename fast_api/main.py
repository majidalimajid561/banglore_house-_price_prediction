import logging

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from config.config import VALID_LOCATIONS
from schema.user_input import BangaloreHouse
from modling.model import prediction, model_version

logger = logging.getLogger(__name__)

app = FastAPI(title="Bangalore House Price API")

# CORS: lets your frontend (a different address) read this API's replies.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "https://banglorehouse-priceprediction-front.vercel.app/",
        # Add your live frontend address here after you deploy it.
        # Use the address from the browser bar, with no "/" at the end.
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.get("/")
def home():
    return {"message": "Bangalore house price API"}


@app.get("/health")
def health():
    return {"status": "ok", "model_version": model_version}


@app.get("/locations")
def locations():
    # The frontend uses this list for its location suggestions.
    return {"locations": sorted(str(place) for place in VALID_LOCATIONS)}


@app.post("/predict")
def prediction_method(user_input: BangaloreHouse):
    input_data = {
        "total_sqft": user_input.area_sqft,
        "bath": user_input.bath,
        "location_processed": user_input.location,
        "bhk": user_input.bhk,
    }
    try:
        price_lakh = float(prediction(input_data))
    except Exception:
        logger.exception("Prediction failed")
        raise HTTPException(status_code=500, detail="Prediction failed")
    return {"price_lakh": round(price_lakh, 2)}
